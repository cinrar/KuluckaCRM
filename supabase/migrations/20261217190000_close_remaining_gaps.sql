-- Remaining correctness: trash cash, Istanbul day, appointment overlap, branch move, audit, activity actor.

create or replace function public.finance_today_istanbul()
returns date
language sql
stable
as $$
  select (now() at time zone 'Europe/Istanbul')::date;
$$;

create or replace function public.finance_account_computed_balance(p_account_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
  select a.opening_balance + coalesce((
    select sum(t.amount)
    from public.finance_transactions t
    left join public.finance_sales s on s.id = t.sale_id
    where t.account_id = a.id
      and public.finance_tx_counts_toward_balance(t.occurred_at, a.opening_balance_at)
      and (t.sale_id is null or s.is_deleted is not true)
  ), 0)
  from public.finance_accounts a
  where a.id = p_account_id;
$$;

create or replace function public.finance_ops_kpis(
  p_branch_id uuid,
  p_from date,
  p_to date
)
returns table (
  currency text,
  net_amount numeric,
  collected_amount numeric,
  refunded_amount numeric,
  expense_amount numeric,
  net_cash_amount numeric,
  outstanding_amount numeric,
  overdue_remaining numeric,
  overdue_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  with currencies as (
    select x.currency from (
      select s.currency::text as currency from public.finance_sales s
      where s.status = 'confirmed' and not s.is_deleted
        and (p_branch_id is null or s.branch_id = p_branch_id)
      union
      select p.currency::text from public.finance_payments p
      join public.finance_sales ps on ps.id = p.sale_id and not ps.is_deleted
      where p.status = 'posted'
        and (p_branch_id is null or p.branch_id = p_branch_id)
      union
      select r.currency::text from public.finance_refunds r
      join public.finance_sales rs on rs.id = r.sale_id and not rs.is_deleted
      where r.status = 'posted'
        and (p_branch_id is null or r.branch_id = p_branch_id)
      union
      select e.currency::text from public.finance_expenses e
      where e.status = 'posted'
        and (p_branch_id is null or e.branch_id = p_branch_id)
    ) x
  ),
  sales as (
    select s.currency::text as currency,
           coalesce(sum(s.net_amount), 0) as net_amount,
           coalesce(sum(s.net_amount - public.finance_sale_collected(s.id) + public.finance_sale_refunded(s.id)), 0) as outstanding_amount
    from public.finance_sales s
    where s.status = 'confirmed' and not s.is_deleted
      and (p_branch_id is null or s.branch_id = p_branch_id)
      and public.finance_date_in_range(s.sale_date, p_from, p_to)
    group by s.currency
  ),
  pays as (
    select p.currency::text as currency, coalesce(sum(p.amount), 0) as collected_amount
    from public.finance_payments p
    join public.finance_sales s on s.id = p.sale_id and not s.is_deleted
    where p.status = 'posted'
      and (p_branch_id is null or p.branch_id = p_branch_id)
      and public.finance_date_in_range(public.finance_istanbul_date(p.paid_at), p_from, p_to)
    group by p.currency
  ),
  refs as (
    select r.currency::text as currency, coalesce(sum(r.amount), 0) as refunded_amount
    from public.finance_refunds r
    join public.finance_sales s on s.id = r.sale_id and not s.is_deleted
    where r.status = 'posted'
      and (p_branch_id is null or r.branch_id = p_branch_id)
      and public.finance_date_in_range(public.finance_istanbul_date(r.refunded_at), p_from, p_to)
    group by r.currency
  ),
  exps as (
    select e.currency::text as currency, coalesce(sum(e.amount), 0) as expense_amount
    from public.finance_expenses e
    where e.status = 'posted'
      and (p_branch_id is null or e.branch_id = p_branch_id)
      and public.finance_date_in_range(e.expense_date, p_from, p_to)
    group by e.currency
  ),
  overdue as (
    select s.currency::text as currency,
           coalesce(sum(public.finance_installment_remaining(i.id)), 0) as overdue_remaining,
           count(*)::int as overdue_count
    from public.finance_installments i
    join public.finance_sales s on s.id = i.sale_id
    where s.status = 'confirmed' and not s.is_deleted
      and (p_branch_id is null or s.branch_id = p_branch_id)
      and i.due_date is not null
      and i.due_date < public.finance_today_istanbul()
      and public.finance_installment_remaining(i.id) > 0
    group by s.currency
  )
  select
    c.currency,
    coalesce(s.net_amount, 0),
    coalesce(p.collected_amount, 0),
    coalesce(r.refunded_amount, 0),
    coalesce(e.expense_amount, 0),
    coalesce(p.collected_amount, 0) - coalesce(r.refunded_amount, 0) - coalesce(e.expense_amount, 0),
    coalesce(s.outstanding_amount, 0),
    coalesce(o.overdue_remaining, 0),
    coalesce(o.overdue_count, 0)
  from currencies c
  left join sales s using (currency)
  left join pays p using (currency)
  left join refs r using (currency)
  left join exps e using (currency)
  left join overdue o using (currency)
  order by c.currency;
$$;


create or replace view public.finance_installment_balances
with (security_invoker = true) as
select
  i.id,
  i.sale_id,
  i.branch_id,
  i.lead_id,
  i.sequence,
  i.title,
  i.due_date,
  i.expected_amount,
  i.currency,
  i.legacy_installment_id,
  i.expected_amount - public.finance_installment_remaining(i.id) as collected_amount,
  public.finance_installment_remaining(i.id) as remaining_amount,
  case
    when public.finance_installment_remaining(i.id) <= 0 then 'paid'
    when i.due_date is not null
      and i.due_date < public.finance_today_istanbul()
      and public.finance_installment_remaining(i.id) > 0 then 'overdue'
    when public.finance_installment_remaining(i.id) < i.expected_amount then 'partial'
    else 'pending'
  end as status
from public.finance_installments i
join public.finance_sales s on s.id = i.sale_id
where not s.is_deleted;

create or replace function public.enforce_fx_rate()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.fx_rate_to_try is null or new.fx_rate_to_try <= 0 or new.fx_rate_to_try > 1000000 then
    raise exception 'Kur geçersiz.';
  end if;
  if new.currency::text = 'TRY' and new.fx_rate_to_try is distinct from 1 then
    raise exception 'TRY kuru 1 olmalıdır.';
  end if;
  return new;
end;
$$;

drop trigger if exists finance_payments_fx on public.finance_payments;
create trigger finance_payments_fx
  before insert or update of currency, fx_rate_to_try on public.finance_payments
  for each row execute function public.enforce_fx_rate();

drop trigger if exists finance_refunds_fx on public.finance_refunds;
create trigger finance_refunds_fx
  before insert or update of currency, fx_rate_to_try on public.finance_refunds
  for each row execute function public.enforce_fx_rate();

drop trigger if exists finance_expenses_fx on public.finance_expenses;
create trigger finance_expenses_fx
  before insert or update of currency, fx_rate_to_try on public.finance_expenses
  for each row execute function public.enforce_fx_rate();

drop trigger if exists finance_sales_fx on public.finance_sales;
create trigger finance_sales_fx
  before insert or update of currency, fx_rate_to_try on public.finance_sales
  for each row execute function public.enforce_fx_rate();

create or replace function public.audit_finance_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.finance_write_audit(
      new.branch_id, 'account.create', 'finance_accounts', new.id::text, null,
      jsonb_build_object('name', new.name, 'currency', new.currency, 'opening_balance', new.opening_balance, 'opening_balance_at', new.opening_balance_at, 'is_active', new.is_active)
    );
  elsif new.is_active is distinct from old.is_active then
    perform public.finance_write_audit(
      new.branch_id, 'account.active', 'finance_accounts', new.id::text,
      jsonb_build_object('is_active', old.is_active),
      jsonb_build_object('is_active', new.is_active)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists finance_accounts_audit on public.finance_accounts;
create trigger finance_accounts_audit
  after insert or update of is_active on public.finance_accounts
  for each row execute function public.audit_finance_account();

create or replace function public.audit_finance_service()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.finance_write_audit(
      null, 'service.create', 'finance_services', new.id::text, null,
      jsonb_build_object('name', new.name, 'code', new.code, 'default_price', new.default_price, 'default_currency', new.default_currency)
    );
  else
    perform public.finance_write_audit(
      null, 'service.update', 'finance_services', new.id::text,
      jsonb_build_object('name', old.name, 'default_price', old.default_price, 'default_currency', old.default_currency),
      jsonb_build_object('name', new.name, 'default_price', new.default_price, 'default_currency', new.default_currency)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists finance_services_audit on public.finance_services;
create trigger finance_services_audit
  after insert or update of name, default_price, default_currency on public.finance_services
  for each row execute function public.audit_finance_service();

create or replace function public.reschedule_finance_installment(
  p_installment_id bigint,
  p_due_date date
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  inst public.finance_installments;
begin
  perform set_config('finance.internal', '1', true);
  select * into inst from public.finance_installments where id = p_installment_id for update;
  if inst.id is null then
    raise exception 'Taksit bulunamadı.';
  end if;
  perform public.finance_assert_branch_access(inst.branch_id);
  update public.finance_installments set due_date = p_due_date where id = inst.id;
  perform public.finance_write_audit(
    inst.branch_id, 'installment.reschedule', 'finance_installments', inst.id::text,
    jsonb_build_object('due_date', inst.due_date),
    jsonb_build_object('due_date', p_due_date)
  );
  return inst.id;
end;
$$;

create or replace function public.move_lead_to_branch(p_lead_id bigint, p_branch_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  lead_row public.leads;
begin
  if not public.is_admin() then
    raise exception 'Adayı başka şubeye yalnız merkez yönetici taşıyabilir.';
  end if;
  select * into lead_row from public.leads where id = p_lead_id;
  if lead_row.id is null then
    raise exception 'Aday bulunamadı.';
  end if;
  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Hedef şube bulunamadı.';
  end if;
  if lead_row.branch_id = p_branch_id then
    return;
  end if;

  perform set_config('finance.internal', '1', true);
  perform set_config('crm.moving_branch', '1', true);

  update public.leads set branch_id = p_branch_id, updated_at = now() where id = p_lead_id;
  update public.tasks set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.application_checklist_items set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.scholarships set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.document_attachments set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.student_notes set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.student_note_attachments set branch_id = p_branch_id
  where note_id in (select id from public.student_notes where lead_id = p_lead_id);
  update public.communication_logs set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.calendar_entries set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.appointments set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.finance_sales set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.finance_installments set branch_id = p_branch_id where lead_id = p_lead_id;
  update public.finance_sale_items as item
  set branch_id = p_branch_id
  from public.finance_sales as sale
  where item.sale_id = sale.id and sale.lead_id = p_lead_id;
  update public.activity_logs set branch_id = p_branch_id where lead_id = p_lead_id;
end;
$$;

grant execute on function public.move_lead_to_branch(bigint, uuid) to authenticated;
revoke all on function public.move_lead_to_branch(bigint, uuid) from public, anon;

drop function if exists public.appointment_owner_overlap(uuid, timestamptz, timestamptz, bigint);

create or replace function public.appointment_owner_overlap(
  p_owner_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_ignore_id bigint default null,
  p_branch_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.appointments a
    where a.owner_id = p_owner_id
      and (p_branch_id is null or a.branch_id = p_branch_id)
      and (p_ignore_id is null or a.id is distinct from p_ignore_id)
      and a.status in ('planlandi', 'onay_bekliyor', 'onaylandi', 'gorusme_basladi')
      and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  );
$$;

grant execute on function public.appointment_owner_overlap(uuid, timestamptz, timestamptz, bigint, uuid) to authenticated;
revoke all on function public.appointment_owner_overlap(uuid, timestamptz, timestamptz, bigint, uuid) from public, anon;

create or replace function public.enforce_appointment_overlap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('crm.moving_branch', true) = '1' then
    return new;
  end if;
  if new.ends_at <= new.starts_at then
    raise exception 'Bitiş saati başlangıçtan sonra olmalıdır.';
  end if;
  if new.status in ('planlandi', 'onay_bekliyor', 'onaylandi', 'gorusme_basladi')
     and public.appointment_owner_overlap(new.owner_id, new.starts_at, new.ends_at, new.id, new.branch_id) then
    raise exception 'Bu çalışan için seçilen saat aralığında başka bir randevu bulunuyor.';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_overlap on public.appointments;
create trigger appointments_overlap
  before insert or update of owner_id, starts_at, ends_at, status, branch_id
  on public.appointments
  for each row execute function public.enforce_appointment_overlap();

create or replace function public.stamp_activity_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  select display_name into actor_name
  from public.profiles
  where id = auth.uid() and is_active = true;
  if actor_name is not null and btrim(actor_name) <> '' then
    new.actor := actor_name;
  end if;
  return new;
end;
$$;

drop trigger if exists activity_logs_stamp_actor on public.activity_logs;
create trigger activity_logs_stamp_actor
  before insert on public.activity_logs
  for each row execute function public.stamp_activity_actor();


create or replace function public.upsert_appointment(
  p_id bigint,
  p_lead_id bigint,
  p_owner_id uuid,
  p_kind text,
  p_mode text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_status text,
  p_outcome text,
  p_notes text,
  p_reminder_minutes integer,
  p_communication_id bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  lead_row public.leads;
  row_id bigint;
  v_status text;
begin
  rec := public.current_profile();
  if rec.id is null then
    raise exception 'Oturum gerekli.';
  end if;
  select * into lead_row from public.leads where id = p_lead_id and coalesce(is_deleted, false) = false;
  if lead_row.id is null then
    raise exception 'Aday bulunamadı.';
  end if;
  if not public.can_access_branch(lead_row.branch_id) then
    raise exception 'Bu şubeye erişiminiz yok.';
  end if;

  if p_ends_at <= p_starts_at then
    raise exception 'Bitiş saati başlangıçtan sonra olmalıdır.';
  end if;

  v_status := coalesce(nullif(p_status, ''), 'planlandi');
  if v_status in ('planlandi', 'onay_bekliyor', 'onaylandi', 'gorusme_basladi')
     and public.appointment_owner_overlap(p_owner_id, p_starts_at, p_ends_at, p_id, lead_row.branch_id) then
    raise exception 'Bu çalışan için seçilen saat aralığında başka bir randevu bulunuyor.';
  end if;

  if p_id is null then
    insert into public.appointments (
      branch_id, lead_id, owner_id, created_by, kind, mode,
      starts_at, ends_at, status, outcome, notes, reminder_minutes, communication_id
    ) values (
      lead_row.branch_id, lead_row.id, p_owner_id, rec.id,
      coalesce(nullif(p_kind, ''), 'Ilk Gorusme'),
      coalesce(nullif(p_mode, ''), 'Ofiste'),
      p_starts_at, p_ends_at, v_status,
      coalesce(p_outcome, ''), coalesce(p_notes, ''),
      coalesce(p_reminder_minutes, 30), p_communication_id
    )
    returning id into row_id;
  else
    update public.appointments
    set owner_id = p_owner_id,
        kind = coalesce(nullif(p_kind, ''), kind),
        mode = coalesce(nullif(p_mode, ''), mode),
        starts_at = p_starts_at,
        ends_at = p_ends_at,
        status = v_status,
        outcome = coalesce(p_outcome, outcome),
        notes = coalesce(p_notes, notes),
        reminder_minutes = coalesce(p_reminder_minutes, reminder_minutes),
        communication_id = coalesce(p_communication_id, communication_id),
        updated_at = now()
    where id = p_id
      and public.can_access_branch(branch_id)
    returning id into row_id;
    if row_id is null then
      raise exception 'Randevu bulunamadı.';
    end if;
  end if;

  return row_id;
end;
$$;


create or replace function public.get_finance_reports(
  p_branch_id uuid default null,
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  branch_filter uuid;
begin
  rec := public.finance_assert_ops();
  branch_filter := case
    when rec.role = 'admin' then p_branch_id
    else rec.branch_id
  end;
  if rec.role = 'branch_manager' then
    perform public.finance_assert_branch_access(rec.branch_id);
  elsif p_branch_id is not null then
    perform public.finance_assert_branch_access(p_branch_id);
  end if;

  return jsonb_build_object(
    'kpis', coalesce((
      select jsonb_agg(to_jsonb(k) order by k.currency)
      from public.finance_ops_kpis(branch_filter, p_from, p_to) k
    ), '[]'::jsonb),
    'sales', coalesce((
      select jsonb_agg(x order by x.sale_date, x.sale_id)
      from (
        select
          s.sale_date,
          b.name as branch_name,
          coalesce(pr.display_name, '') as staff_name,
          coalesce(svc.name, it.description, '') as service_name,
          coalesce(l.full_name, '') as customer_name,
          s.list_amount,
          s.discount_amount,
          s.net_amount,
          s.currency::text as currency,
          s.id as sale_id
        from public.finance_sales s
        join public.branches b on b.id = s.branch_id
        left join public.profiles pr on pr.id = s.sold_by
        left join public.leads l on l.id = s.lead_id
        left join public.finance_sale_items it on it.sale_id = s.id
        left join public.finance_services svc on svc.id = it.service_id
        where s.status = 'confirmed' and not s.is_deleted
          and (branch_filter is null or s.branch_id = branch_filter)
          and public.finance_date_in_range(s.sale_date, p_from, p_to)
      ) x
    ), '[]'::jsonb),
    'collections', coalesce((
      select jsonb_agg(x order by x.paid_at desc, x.payment_id)
      from (
        select
          public.finance_istanbul_date(p.paid_at) as paid_date,
          p.paid_at,
          b.name as branch_name,
          coalesce(l.full_name, '') as customer_name,
          p.sale_id,
          coalesce(m.name, '') as method_name,
          coalesce(a.name, '') as account_name,
          p.amount,
          p.currency::text as currency,
          p.id as payment_id
        from public.finance_payments p
        join public.branches b on b.id = p.branch_id
        left join public.leads l on l.id = p.lead_id
        left join public.finance_payment_methods m on m.id = p.payment_method_id
        left join public.finance_accounts a on a.id = p.account_id
        where p.status = 'posted'
          and exists (
            select 1 from public.finance_sales live_sale
            where live_sale.id = p.sale_id and not live_sale.is_deleted
          )
          and (branch_filter is null or p.branch_id = branch_filter)
          and public.finance_date_in_range(public.finance_istanbul_date(p.paid_at), p_from, p_to)
      ) x
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(x order by x.expense_date desc, x.expense_id)
      from (
        select
          e.expense_date,
          b.name as branch_name,
          coalesce(c.name, '') as category_name,
          coalesce(a.name, '') as account_name,
          e.amount,
          e.currency::text as currency,
          e.id as expense_id
        from public.finance_expenses e
        join public.branches b on b.id = e.branch_id
        left join public.finance_expense_categories c on c.id = e.category_id
        left join public.finance_accounts a on a.id = e.account_id
        where e.status = 'posted'
          and (branch_filter is null or e.branch_id = branch_filter)
          and public.finance_date_in_range(e.expense_date, p_from, p_to)
      ) x
    ), '[]'::jsonb),
    'receivables', coalesce((
      select jsonb_agg(x order by x.customer_name)
      from (
        select
          s.lead_id,
          coalesce(l.full_name, '') as customer_name,
          s.currency::text as currency,
          sum(s.net_amount) as net_amount,
          sum(public.finance_sale_collected(s.id)) as collected_amount,
          sum(public.finance_sale_refunded(s.id)) as refunded_amount,
          sum(s.net_amount - public.finance_sale_collected(s.id) + public.finance_sale_refunded(s.id)) as outstanding_amount,
          coalesce((
            select sum(public.finance_installment_remaining(i.id))
            from public.finance_installments i
            join public.finance_sales s2 on s2.id = i.sale_id
            where s2.lead_id is not distinct from s.lead_id
              and s2.currency = s.currency
              and s2.status = 'confirmed' and not s2.is_deleted
              and (branch_filter is null or s2.branch_id = branch_filter)
              and i.due_date < public.finance_today_istanbul()
              and public.finance_installment_remaining(i.id) > 0
          ), 0) as overdue_amount
        from public.finance_sales s
        left join public.leads l on l.id = s.lead_id
        where s.status = 'confirmed' and not s.is_deleted
          and (branch_filter is null or s.branch_id = branch_filter)
        group by s.lead_id, l.full_name, s.currency
      ) x
    ), '[]'::jsonb),
    'cash_flow', coalesce((
      select jsonb_agg(jsonb_build_object(
        'currency', k.currency,
        'collected_amount', k.collected_amount,
        'refunded_amount', k.refunded_amount,
        'expense_amount', k.expense_amount,
        'net_cash_amount', k.net_cash_amount
      ) order by k.currency)
      from public.finance_ops_kpis(branch_filter, p_from, p_to) k
    ), '[]'::jsonb),
    'branches', coalesce((
      select jsonb_agg(x order by x.branch_name)
      from (
        select
          b.id as branch_id,
          b.name as branch_name,
          k.currency,
          k.net_amount,
          k.collected_amount,
          k.expense_amount,
          k.net_cash_amount,
          k.outstanding_amount
        from public.branches b
        join lateral public.finance_ops_kpis(b.id, p_from, p_to) k on true
        where branch_filter is null or b.id = branch_filter
      ) x
    ), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(x order by x.service_name)
      from (
        select
          coalesce(svc.name, it.description, 'Hizmet') as service_name,
          s.currency::text as currency,
          count(distinct s.id)::int as sale_count,
          coalesce(sum(round(it.line_total * (s.net_amount / nullif(s.list_amount, 0)), 2)), 0) as net_amount,
          coalesce(sum(round(it.line_total * (s.net_amount / nullif(s.list_amount, 0))
            * (public.finance_sale_collected(s.id) / nullif(s.net_amount, 0)), 2)), 0) as collected_amount
        from public.finance_sales s
        join public.finance_sale_items it on it.sale_id = s.id
        left join public.finance_services svc on svc.id = it.service_id
        where s.status = 'confirmed' and not s.is_deleted
          and (branch_filter is null or s.branch_id = branch_filter)
          and public.finance_date_in_range(s.sale_date, p_from, p_to)
        group by coalesce(svc.name, it.description, 'Hizmet'), s.currency
      ) x
    ), '[]'::jsonb),
    'staff', coalesce((
      select jsonb_agg(x order by x.staff_name)
      from (
        select
          coalesce(pr.display_name, 'Belirtilmedi') as staff_name,
          s.currency::text as currency,
          count(*)::int as sale_count,
          coalesce(sum(s.net_amount), 0) as net_amount,
          coalesce(sum(public.finance_sale_collected(s.id)), 0) as collected_amount
        from public.finance_sales s
        left join public.profiles pr on pr.id = s.sold_by
        where s.status = 'confirmed' and not s.is_deleted
          and (branch_filter is null or s.branch_id = branch_filter)
          and public.finance_date_in_range(s.sale_date, p_from, p_to)
        group by coalesce(pr.display_name, 'Belirtilmedi'), s.currency
      ) x
    ), '[]'::jsonb),
    'overdue', coalesce((
      select jsonb_agg(x order by x.due_date, x.installment_id)
      from (
        select
          coalesce(l.full_name, '') as customer_name,
          i.title as installment_title,
          i.due_date,
          public.finance_installment_remaining(i.id) as remaining_amount,
          i.currency::text as currency,
          (public.finance_today_istanbul() - i.due_date) as days_overdue,
          i.id as installment_id
        from public.finance_installments i
        join public.finance_sales s on s.id = i.sale_id
        left join public.leads l on l.id = s.lead_id
        where s.status = 'confirmed' and not s.is_deleted
          and (branch_filter is null or s.branch_id = branch_filter)
          and i.due_date is not null
          and i.due_date < public.finance_today_istanbul()
          and public.finance_installment_remaining(i.id) > 0
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

grant select on table public.finance_installment_balances to authenticated;
grant select on table public.finance_sale_balances to authenticated;
grant execute on function public.get_lead_finance_summary(bigint) to authenticated;
grant execute on function public.get_teacher_finance_deadlines() to authenticated;
grant execute on function public.get_finance_ops_summary(uuid, date, date) to authenticated;
