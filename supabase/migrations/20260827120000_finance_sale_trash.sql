-- Satış soft-delete: Sil çöp kutusuna taşır, Geri Al ile döner.

alter table public.finance_sales
  add column if not exists is_deleted boolean not null default false,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles (id) on delete set null;

create index if not exists finance_sales_trash_idx
  on public.finance_sales (branch_id, deleted_at desc)
  where is_deleted;

comment on column public.finance_sales.is_deleted is 'Çöp kutusuna taşınmış satış. Listeler ve alacak özetleri hariç tutar.';

create or replace function public.finance_protect_confirmed_sale()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if not public.finance_internal_enabled() then
      raise exception 'Satış kayıtları silinemez.';
    end if;
    if old.status is distinct from 'draft' then
      raise exception 'Yalnızca taslak satış silinebilir.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' and not public.finance_internal_enabled() then
      raise exception 'Satış yalnızca taslak olarak oluşturulabilir.';
    end if;
    if new.currency = 'TRY' and new.fx_rate_to_try is distinct from 1 then
      new.fx_rate_to_try := 1;
    end if;
    new.is_deleted := coalesce(new.is_deleted, false);
    return new;
  end if;

  if old.is_deleted and new.is_deleted then
    raise exception 'Çöp kutusundaki satış değiştirilemez. Önce geri alın.';
  end if;
  if old.is_deleted and not new.is_deleted then
    if not public.finance_internal_enabled() then
      raise exception 'Satış yalnızca restore_finance_sale ile geri alınır.';
    end if;
    return new;
  end if;
  if not old.is_deleted and new.is_deleted then
    if not public.finance_internal_enabled() then
      raise exception 'Satış yalnızca çöp kutusuna RPC ile taşınabilir.';
    end if;
    return new;
  end if;

  if old.status = 'confirmed' then
    if new.currency is distinct from old.currency
      or new.fx_rate_to_try is distinct from old.fx_rate_to_try
      or new.branch_id is distinct from old.branch_id
    then
      raise exception 'Onaylı satışın para birimi, kuru veya şubesi değiştirilemez.';
    end if;
    if not public.finance_internal_enabled() then
      if new.list_amount is distinct from old.list_amount
        or new.discount_amount is distinct from old.discount_amount
        or new.discount_percent is distinct from old.discount_percent
        or new.lead_id is distinct from old.lead_id
      then
        raise exception 'Onaylı satışın tutarı veya adayı yalnızca finans düzenleme RPC ile değiştirilebilir.';
      end if;
    end if;
    if new.status = 'draft' then
      raise exception 'Onaylı satış taslağa döndürülemez.';
    end if;
    if new.status = 'cancelled' and not public.finance_internal_enabled() then
      raise exception 'Onaylı satış yalnızca cancel_finance_sale ile iptal edilebilir.';
    end if;
  end if;

  if old.status = 'cancelled' and new.status is distinct from 'cancelled' then
    raise exception 'İptal edilmiş satış yeniden açılamaz.';
  end if;

  if old.status = 'draft' and new.status = 'confirmed' and not public.finance_internal_enabled() then
    raise exception 'Satış yalnızca confirm_finance_sale ile onaylanır.';
  end if;

  return new;
end;
$$;

create or replace function public.finance_protect_sale_items()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  sale_status text;
  sale_deleted boolean;
begin
  select s.status, s.is_deleted
    into sale_status, sale_deleted
  from public.finance_sales s
  where s.id = coalesce(new.sale_id, old.sale_id);

  if coalesce(sale_deleted, false) then
    raise exception 'Bu satış çöp kutusunda. Önce geri alın.';
  end if;
  if sale_status = 'confirmed' and not public.finance_internal_enabled() then
    raise exception 'Onaylı satış kalemleri değiştirilemez.';
  end if;
  if sale_status = 'cancelled' then
    raise exception 'İptal satışın kalemleri değiştirilemez.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.finance_block_trashed_sale()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  trashed boolean;
begin
  select s.is_deleted into trashed
  from public.finance_sales s
  where s.id = coalesce(new.sale_id, old.sale_id);
  if coalesce(trashed, false) then
    raise exception 'Bu satış çöp kutusunda. Önce geri alın.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_installments_block_trash on public.finance_installments;
create trigger finance_installments_block_trash
  before insert or update on public.finance_installments
  for each row execute function public.finance_block_trashed_sale();

drop trigger if exists finance_payments_block_trash on public.finance_payments;
create trigger finance_payments_block_trash
  before insert or update on public.finance_payments
  for each row execute function public.finance_block_trashed_sale();

drop trigger if exists finance_refunds_block_trash on public.finance_refunds;
create trigger finance_refunds_block_trash
  before insert or update on public.finance_refunds
  for each row execute function public.finance_block_trashed_sale();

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
  coalesce((
    select sum(a.amount)
    from public.finance_payment_allocations a
    join public.finance_payments p on p.id = a.payment_id
    where a.installment_id = i.id
      and p.status = 'posted'
  ), 0) as collected_amount,
  public.finance_installment_remaining(i.id) as remaining_amount,
  case
    when public.finance_installment_remaining(i.id) <= 0 then 'paid'
    when i.due_date is not null
      and i.due_date < current_date
      and public.finance_installment_remaining(i.id) > 0 then 'overdue'
    when coalesce((
      select sum(a.amount)
      from public.finance_payment_allocations a
      join public.finance_payments p on p.id = a.payment_id
      where a.installment_id = i.id
        and p.status = 'posted'
    ), 0) > 0 then 'partial'
    else 'pending'
  end as status
from public.finance_installments i
join public.finance_sales s on s.id = i.sale_id
where not s.is_deleted;

create or replace view public.finance_sale_balances
with (security_invoker = true) as
select
  s.id,
  s.branch_id,
  s.lead_id,
  s.sale_date,
  s.status,
  s.currency,
  s.fx_rate_to_try,
  s.list_amount,
  s.discount_amount,
  s.net_amount,
  public.finance_sale_collected(s.id) as collected_amount,
  public.finance_sale_refunded(s.id) as refunded_amount,
  s.net_amount - public.finance_sale_collected(s.id) + public.finance_sale_refunded(s.id) as outstanding_amount,
  s.legacy_source,
  s.created_at
from public.finance_sales s
where not s.is_deleted;

create or replace function public.soft_delete_finance_sale(p_sale_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  sale public.finance_sales;
begin
  perform set_config('finance.internal', '1', true);
  select * into sale from public.finance_sales where id = p_sale_id for update;
  if sale.id is null then
    raise exception 'Satış bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(sale.branch_id);
  if sale.is_deleted then
    return sale.id;
  end if;

  update public.finance_sales
  set is_deleted = true,
      deleted_at = now(),
      deleted_by = rec.id
  where id = sale.id;

  perform public.finance_write_audit(
    sale.branch_id, 'sale.soft_delete', 'finance_sales', sale.id::text,
    jsonb_build_object('status', sale.status, 'net_amount', sale.net_amount, 'actor_id', rec.id),
    jsonb_build_object('is_deleted', true)
  );
  return sale.id;
end;
$$;

create or replace function public.restore_finance_sale(p_sale_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  sale public.finance_sales;
begin
  perform set_config('finance.internal', '1', true);
  select * into sale from public.finance_sales where id = p_sale_id for update;
  if sale.id is null then
    raise exception 'Satış bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(sale.branch_id);
  if not sale.is_deleted then
    return sale.id;
  end if;

  update public.finance_sales
  set is_deleted = false,
      deleted_at = null,
      deleted_by = null
  where id = sale.id;

  perform public.finance_write_audit(
    sale.branch_id, 'sale.restore', 'finance_sales', sale.id::text,
    jsonb_build_object('is_deleted', true, 'actor_id', rec.id),
    jsonb_build_object('is_deleted', false)
  );
  return sale.id;
end;
$$;

create or replace function public.delete_finance_sale_draft(p_sale_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.soft_delete_finance_sale(p_sale_id);
end;
$$;

grant execute on function public.soft_delete_finance_sale(bigint) to authenticated;
grant execute on function public.restore_finance_sale(bigint) to authenticated;
grant execute on function public.delete_finance_sale_draft(bigint) to authenticated;
revoke all on function public.soft_delete_finance_sale(bigint) from public, anon;
revoke all on function public.restore_finance_sale(bigint) from public, anon;
revoke all on function public.delete_finance_sale_draft(bigint) from public, anon;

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
        'currency', x.currency, 'net_amount', x.net_amount, 'collected_amount', x.collected_amount,
        'refunded_amount', x.refunded_amount, 'outstanding_amount', x.outstanding_amount
      ) order by x.currency)
      from (
        select s.currency::text as currency, sum(s.net_amount) as net_amount,
          sum(public.finance_sale_collected(s.id)) as collected_amount,
          sum(public.finance_sale_refunded(s.id)) as refunded_amount,
          sum(s.net_amount - public.finance_sale_collected(s.id) + public.finance_sale_refunded(s.id)) as outstanding_amount
        from public.finance_sales s
        where s.lead_id = p_lead_id and s.status = 'confirmed' and not s.is_deleted
        group by s.currency
      ) x
    ), '[]'::jsonb),
    'upcoming_installment', (
      select jsonb_build_object('title', i.title, 'due_date', i.due_date,
        'remaining_amount', public.finance_installment_remaining(i.id), 'currency', i.currency)
      from public.finance_installments i
      join public.finance_sales s on s.id = i.sale_id
      where s.lead_id = p_lead_id and s.status = 'confirmed' and not s.is_deleted
        and public.finance_installment_remaining(i.id) > 0 and i.due_date is not null and i.due_date >= current_date
      order by i.due_date, i.sequence limit 1
    ),
    'overdue_installments', coalesce((
      select jsonb_agg(jsonb_build_object('title', q.title, 'due_date', q.due_date,
        'remaining_amount', q.remaining_amount, 'currency', q.currency) order by q.due_date, q.sequence)
      from (
        select i.title, i.due_date, i.sequence, i.currency, public.finance_installment_remaining(i.id) as remaining_amount
        from public.finance_installments i
        join public.finance_sales s on s.id = i.sale_id
        where s.lead_id = p_lead_id and s.status = 'confirmed' and not s.is_deleted
          and public.finance_installment_remaining(i.id) > 0 and i.due_date is not null and i.due_date < current_date
        order by i.due_date, i.sequence limit 20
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
    and not s.is_deleted
    and public.finance_teacher_can_read_lead(i.lead_id)
    and public.finance_installment_remaining(i.id) > 0;
end;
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
      where p.status = 'posted'
        and (p_branch_id is null or p.branch_id = p_branch_id)
      union
      select r.currency::text from public.finance_refunds r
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
    where p.status = 'posted'
      and (p_branch_id is null or p.branch_id = p_branch_id)
      and public.finance_date_in_range(public.finance_istanbul_date(p.paid_at), p_from, p_to)
    group by p.currency
  ),
  refs as (
    select r.currency::text as currency, coalesce(sum(r.amount), 0) as refunded_amount
    from public.finance_refunds r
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
      and i.due_date < current_date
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

create or replace function public.get_finance_ops_summary(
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
    'currencies', coalesce((
      select jsonb_agg(jsonb_build_object(
        'currency', k.currency,
        'net_amount', k.net_amount,
        'collected_amount', k.collected_amount,
        'refunded_amount', k.refunded_amount,
        'expense_amount', k.expense_amount,
        'net_cash_amount', k.net_cash_amount,
        'outstanding_amount', k.outstanding_amount,
        'overdue_remaining', k.overdue_remaining,
        'overdue_count', k.overdue_count
      ) order by k.currency)
      from public.finance_ops_kpis(branch_filter, p_from, p_to) k
    ), '[]'::jsonb),
    'draft_sales', (
      select count(*)::int from public.finance_sales s
      where s.status = 'draft' and not s.is_deleted
        and (branch_filter is null or s.branch_id = branch_filter)
        and public.finance_date_in_range(s.sale_date, p_from, p_to)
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
              and i.due_date < current_date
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
          (current_date - i.due_date) as days_overdue,
          i.id as installment_id
        from public.finance_installments i
        join public.finance_sales s on s.id = i.sale_id
        left join public.leads l on l.id = s.lead_id
        where s.status = 'confirmed' and not s.is_deleted
          and (branch_filter is null or s.branch_id = branch_filter)
          and i.due_date is not null
          and i.due_date < current_date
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
grant execute on function public.get_finance_reports(uuid, date, date) to authenticated;
