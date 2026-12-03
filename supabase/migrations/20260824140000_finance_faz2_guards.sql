-- Faz 2 öncesi: legacy yazma kilidi, açılış bakiyesi tarihi, teacher-safe özet

create or replace function public.finance_tx_counts_toward_balance(
  p_occurred_at timestamptz,
  p_opening_balance_at date
)
returns boolean
language sql
immutable
as $$
  select (p_occurred_at at time zone 'Europe/Istanbul')::date >= p_opening_balance_at;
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
    where t.account_id = a.id
      and public.finance_tx_counts_toward_balance(t.occurred_at, a.opening_balance_at)
  ), 0)
  from public.finance_accounts a
  where a.id = p_account_id;
$$;

create or replace view public.finance_account_balances
with (security_invoker = true) as
select
  a.id,
  a.branch_id,
  a.name,
  a.account_type,
  a.currency,
  a.opening_balance,
  a.opening_balance_at,
  a.is_active,
  public.finance_account_computed_balance(a.id) as balance,
  a.created_at,
  a.updated_at
from public.finance_accounts a;

comment on view public.finance_account_balances is
  'Bakiye = opening_balance + sum(hareketler where local date >= opening_balance_at).';

create or replace function public.get_finance_account_balance(p_account_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  acc public.finance_accounts;
begin
  select * into acc from public.finance_accounts where id = p_account_id;
  if acc.id is null then
    raise exception 'Hesap bulunamadı.';
  end if;
  perform public.finance_assert_branch_access(acc.branch_id);
  return public.finance_account_computed_balance(acc.id);
end;
$$;

create or replace function public.finance_block_legacy_writes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'payment_installments salt okunur. Yeni kayıtlar finance_* üzerinden oluşturulur.';
end;
$$;

drop trigger if exists payment_installments_no_write on public.payment_installments;
create trigger payment_installments_no_write
  before insert or update or delete on public.payment_installments
  for each row execute function public.finance_block_legacy_writes();

drop policy if exists payments_insert_ops on public.payment_installments;
drop policy if exists payments_update_ops on public.payment_installments;
drop policy if exists payments_delete_ops on public.payment_installments;

revoke insert, update, delete on table public.payment_installments from authenticated, anon, public;

create or replace function public.get_lead_finance_summary(p_lead_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  result jsonb;
begin
  if p_lead_id is null or not public.finance_can_read_lead(p_lead_id) then
    raise exception 'Bu adayın finansal özetine erişiminiz yok.';
  end if;
  rec := public.finance_require_profile();
  if rec.role = 'teacher' and not public.finance_teacher_can_read_lead(p_lead_id) then
    raise exception 'Bu adayın finansal özetine erişiminiz yok.';
  end if;

  select jsonb_build_object(
    'lead_id', p_lead_id,
    'currencies', coalesce((
      select jsonb_agg(jsonb_build_object(
        'currency', x.currency,
        'net_amount', x.net_amount,
        'collected_amount', x.collected_amount,
        'refunded_amount', x.refunded_amount,
        'outstanding_amount', x.outstanding_amount
      ) order by x.currency)
      from (
        select
          s.currency::text as currency,
          sum(s.net_amount) as net_amount,
          sum(public.finance_sale_collected(s.id)) as collected_amount,
          sum(public.finance_sale_refunded(s.id)) as refunded_amount,
          sum(s.net_amount - public.finance_sale_collected(s.id) + public.finance_sale_refunded(s.id)) as outstanding_amount
        from public.finance_sales s
        where s.lead_id = p_lead_id
          and s.status = 'confirmed'
        group by s.currency
      ) x
    ), '[]'::jsonb),
    'upcoming_installment', (
      select jsonb_build_object(
        'title', i.title,
        'due_date', i.due_date,
        'remaining_amount', public.finance_installment_remaining(i.id),
        'currency', i.currency
      )
      from public.finance_installments i
      join public.finance_sales s on s.id = i.sale_id
      where s.lead_id = p_lead_id
        and s.status = 'confirmed'
        and public.finance_installment_remaining(i.id) > 0
        and i.due_date is not null
        and i.due_date >= current_date
      order by i.due_date, i.sequence
      limit 1
    ),
    'overdue_installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', q.title,
        'due_date', q.due_date,
        'remaining_amount', q.remaining_amount,
        'currency', q.currency
      ) order by q.due_date, q.sequence)
      from (
        select i.title, i.due_date, i.sequence, i.currency,
               public.finance_installment_remaining(i.id) as remaining_amount
        from public.finance_installments i
        join public.finance_sales s on s.id = i.sale_id
        where s.lead_id = p_lead_id
          and s.status = 'confirmed'
          and public.finance_installment_remaining(i.id) > 0
          and i.due_date is not null
          and i.due_date < current_date
        order by i.due_date, i.sequence
        limit 20
      ) q
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

create or replace function public.get_teacher_finance_deadlines()
returns table (
  id bigint,
  lead_id bigint,
  lead_name text,
  title text,
  due_date date,
  remaining_amount numeric,
  currency text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
begin
  rec := public.finance_require_profile();
  if rec.role is distinct from 'teacher' then
    raise exception 'Bu özet yalnızca öğretmen içindir.';
  end if;
  return query
  select i.id, i.lead_id, coalesce(l.full_name, ''), i.title, i.due_date,
         public.finance_installment_remaining(i.id), i.currency::text
  from public.finance_installments i
  join public.finance_sales s on s.id = i.sale_id
  join public.leads l on l.id = i.lead_id
  where s.status = 'confirmed'
    and public.finance_teacher_can_read_lead(i.lead_id)
    and public.finance_installment_remaining(i.id) > 0;
end;
$$;

create or replace function public.get_finance_ops_summary(p_branch_id uuid default null)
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
    'currencies', coalesce((
      select jsonb_agg(jsonb_build_object(
        'currency', x.currency,
        'net_amount', x.net_amount,
        'collected_amount', x.collected_amount,
        'refunded_amount', x.refunded_amount,
        'outstanding_amount', x.outstanding_amount,
        'overdue_remaining', x.overdue_remaining,
        'overdue_count', x.overdue_count
      ) order by x.currency)
      from (
        select
          s.currency::text as currency,
          sum(s.net_amount) as net_amount,
          sum(public.finance_sale_collected(s.id)) as collected_amount,
          sum(public.finance_sale_refunded(s.id)) as refunded_amount,
          sum(s.net_amount - public.finance_sale_collected(s.id) + public.finance_sale_refunded(s.id)) as outstanding_amount,
          coalesce((
            select sum(public.finance_installment_remaining(i.id))
            from public.finance_installments i
            join public.finance_sales s2 on s2.id = i.sale_id
            where s2.status = 'confirmed'
              and s2.currency = s.currency
              and (branch_filter is null or s2.branch_id = branch_filter)
              and i.due_date < current_date
              and public.finance_installment_remaining(i.id) > 0
          ), 0) as overdue_remaining,
          coalesce((
            select count(*)::int
            from public.finance_installments i
            join public.finance_sales s2 on s2.id = i.sale_id
            where s2.status = 'confirmed'
              and s2.currency = s.currency
              and (branch_filter is null or s2.branch_id = branch_filter)
              and i.due_date < current_date
              and public.finance_installment_remaining(i.id) > 0
          ), 0) as overdue_count
        from public.finance_sales s
        where s.status = 'confirmed'
          and (branch_filter is null or s.branch_id = branch_filter)
        group by s.currency
      ) x
    ), '[]'::jsonb),
    'draft_sales', (
      select count(*)::int from public.finance_sales s
      where s.status = 'draft' and (branch_filter is null or s.branch_id = branch_filter)
    ),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id,
        'name', b.name,
        'account_type', b.account_type,
        'currency', b.currency,
        'balance', b.balance
      ) order by b.name)
      from public.finance_account_balances b
      where b.is_active
        and (branch_filter is null or b.branch_id = branch_filter)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.create_finance_sale(
  p_lead_id bigint,
  p_sale_date date,
  p_list_amount numeric,
  p_discount_amount numeric,
  p_currency text,
  p_fx_rate_to_try numeric,
  p_notes text,
  p_items jsonb default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  lead_row public.leads;
  sale_id bigint;
  item jsonb;
  list_amt numeric;
  disc numeric;
  fx numeric;
begin
  perform set_config('finance.internal', '1', true);
  select * into lead_row from public.leads where id = p_lead_id and coalesce(is_deleted, false) = false;
  if lead_row.id is null then
    raise exception 'Aday bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(lead_row.branch_id);

  list_amt := coalesce(p_list_amount, 0);
  disc := coalesce(p_discount_amount, 0);
  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    list_amt := 0;
    for item in select value from jsonb_array_elements(p_items)
    loop
      list_amt := list_amt + round(coalesce((item->>'quantity')::numeric, 1) * (item->>'unit_price')::numeric, 2);
    end loop;
  end if;
  if list_amt < 0 or disc < 0 or disc > list_amt then
    raise exception 'Satış tutarı geçersiz.';
  end if;

  fx := case when p_currency = 'TRY' then 1 else p_fx_rate_to_try end;
  if fx is null or fx <= 0 then
    raise exception 'Kur kilitlenmeli ve 0''dan büyük olmalıdır.';
  end if;

  insert into public.finance_sales (
    branch_id, lead_id, sold_by, sale_date, list_amount, discount_amount,
    currency, fx_rate_to_try, status, notes, created_by
  ) values (
    lead_row.branch_id, lead_row.id, rec.id, coalesce(p_sale_date, current_date),
    list_amt, disc, p_currency::public.finance_currency, fx, 'draft',
    coalesce(p_notes, ''), rec.id
  ) returning id into sale_id;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for item in select value from jsonb_array_elements(p_items)
    loop
      insert into public.finance_sale_items (
        sale_id, branch_id, service_id, description, quantity, unit_price
      ) values (
        sale_id,
        lead_row.branch_id,
        nullif(item->>'service_id', '')::uuid,
        coalesce(nullif(item->>'description', ''), 'Hizmet'),
        coalesce((item->>'quantity')::numeric, 1),
        (item->>'unit_price')::numeric
      );
    end loop;
  end if;

  perform public.finance_write_audit(
    lead_row.branch_id, 'sale.create_draft', 'finance_sales', sale_id::text, null,
    jsonb_build_object('list_amount', list_amt, 'currency', p_currency)
  );
  return sale_id;
end;
$$;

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
  return inst.id;
end;
$$;

grant execute on function public.get_lead_finance_summary(bigint) to authenticated;
grant execute on function public.get_teacher_finance_deadlines() to authenticated;
grant execute on function public.get_finance_ops_summary(uuid) to authenticated;
grant execute on function public.create_finance_sale(bigint, date, numeric, numeric, text, numeric, text, jsonb) to authenticated;
grant execute on function public.reschedule_finance_installment(bigint, date) to authenticated;
grant execute on function public.finance_account_computed_balance(uuid) to authenticated;
grant execute on function public.finance_tx_counts_toward_balance(timestamptz, date) to authenticated;

revoke all on function public.get_teacher_finance_deadlines() from public, anon;
revoke all on function public.get_finance_ops_summary(uuid) from public, anon;
revoke all on function public.create_finance_sale(bigint, date, numeric, numeric, text, numeric, text, jsonb) from public, anon;
revoke all on function public.reschedule_finance_installment(bigint, date) from public, anon;
revoke all on function public.get_lead_finance_summary(bigint) from public, anon;
