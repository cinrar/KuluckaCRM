-- Faz 1: Bakiye / AR / taksit durumu view'ları (security_invoker → RLS uygulanır)
-- Hesap bakiyesi client'ta hesaplanmaz; opening_balance + sum(ledger.amount)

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
  a.opening_balance + coalesce((
    select sum(t.amount)
    from public.finance_transactions t
    where t.account_id = a.id
  ), 0) as balance,
  a.created_at,
  a.updated_at
from public.finance_accounts a;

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
from public.finance_installments i;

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
from public.finance_sales s;

create or replace view public.finance_legacy_validation
with (security_invoker = true) as
with old_agg as (
  select
    pi.branch_id,
    pi.lead_id,
    pi.currency,
    count(*)::integer as old_installment_count,
    round(sum(pi.amount)::numeric, 2) as old_expected_total,
    round(sum(case when pi.is_paid then pi.amount else 0 end)::numeric, 2) as old_paid_total
  from public.payment_installments pi
  where pi.amount > 0
  group by pi.branch_id, pi.lead_id, pi.currency
),
new_agg as (
  select
    s.branch_id,
    s.lead_id,
    s.currency::text as currency,
    s.id as sale_id,
    s.net_amount as new_net_amount,
    (
      select count(*)::integer
      from public.finance_installments i
      where i.sale_id = s.id
    ) as new_installment_count,
    public.finance_sale_collected(s.id) as new_collected_total,
    public.finance_sale_refunded(s.id) as new_refunded_total
  from public.finance_sales s
  where s.legacy_source = 'payment_installments'
)
select
  coalesce(o.branch_id, n.branch_id) as branch_id,
  coalesce(o.lead_id, n.lead_id) as lead_id,
  coalesce(o.currency, n.currency) as currency,
  n.sale_id,
  coalesce(o.old_installment_count, 0) as old_installment_count,
  coalesce(n.new_installment_count, 0) as new_installment_count,
  coalesce(o.old_expected_total, 0) as old_expected_total,
  coalesce(n.new_net_amount, 0) as new_net_amount,
  coalesce(o.old_paid_total, 0) as old_paid_total,
  coalesce(n.new_collected_total, 0) as new_collected_total,
  coalesce(n.new_refunded_total, 0) as new_refunded_total,
  (
    o.lead_id is null
    or n.sale_id is null
    or coalesce(o.old_expected_total, 0) is distinct from coalesce(n.new_net_amount, 0)
    or coalesce(o.old_paid_total, 0) is distinct from coalesce(n.new_collected_total, 0)
    or coalesce(o.old_installment_count, 0) is distinct from coalesce(n.new_installment_count, 0)
  ) as has_mismatch
from old_agg o
full outer join new_agg n
  on n.lead_id = o.lead_id
 and n.currency = o.currency
 and n.branch_id = o.branch_id;

comment on view public.finance_account_balances is 'Kasa/banka bakiyesi: opening_balance + sum(finance_transactions.amount).';
comment on view public.finance_legacy_validation is 'Eski payment_installments toplamları ile yeni finance_* toplamlarının karşılaştırması.';

create or replace function public.get_finance_legacy_validation()
returns setof public.finance_legacy_validation
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
begin
  rec := public.finance_assert_ops();
  return query
  select v.*
  from public.finance_legacy_validation v
  where rec.role = 'admin'
     or v.branch_id is not distinct from rec.branch_id;
end;
$$;
