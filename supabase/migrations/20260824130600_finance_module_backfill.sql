-- Faz 1 backfill: payment_installments → finance_sales + finance_installments (+ ödenmişler için payment/ledger)
-- Eski tablo silinmez. Idempotent: legacy_installment_id / idempotency_key.
-- Confirmed satış tutarı kilitli olduğu için mevcut legacy satışa sonradan taksit EKLENMEZ.
-- Dövizli eski kayıtlarda historical kur yok; fx_rate_to_try = 1 kilitlenir (raporda belirtilir).

insert into public.finance_sales (
  branch_id, lead_id, sale_date, list_amount, discount_amount, currency, fx_rate_to_try,
  status, notes, legacy_source
)
select
  g.branch_id,
  g.lead_id,
  g.sale_date,
  g.list_amount,
  0,
  g.currency,
  1,
  'confirmed',
  case
    when g.currency = 'TRY' then 'legacy backfill from payment_installments'
    else 'legacy backfill from payment_installments; fx_rate_to_try=1 because historical FX was not stored'
  end,
  'payment_installments'
from (
  select
    pi.branch_id,
    pi.lead_id,
    pi.currency::public.finance_currency as currency,
    round(sum(pi.amount)::numeric, 2)::numeric(14, 2) as list_amount,
    least(
      coalesce(min(pi.created_at)::date, current_date),
      coalesce(
        min(case when pi.due_date ~ '^\d{4}-\d{2}-\d{2}' then left(pi.due_date, 10)::date end),
        current_date
      )
    ) as sale_date
  from public.payment_installments pi
  where pi.amount > 0
  group by pi.branch_id, pi.lead_id, pi.currency
) g
where not exists (
  select 1
  from public.finance_sales s
  where s.lead_id = g.lead_id
    and s.currency::text = g.currency::text
    and s.legacy_source = 'payment_installments'
);

insert into public.finance_installments (
  sale_id, branch_id, lead_id, sequence, title, due_date, expected_amount, currency, legacy_installment_id
)
select
  s.id,
  pi.branch_id,
  pi.lead_id,
  row_number() over (partition by s.id order by pi.id)::integer,
  coalesce(nullif(btrim(pi.title), ''), 'Taksit'),
  case
    when pi.due_date ~ '^\d{4}-\d{2}-\d{2}' then left(pi.due_date, 10)::date
    else null
  end,
  round(pi.amount::numeric, 2)::numeric(14, 2),
  pi.currency::public.finance_currency,
  pi.id
from public.payment_installments pi
join public.finance_sales s
  on s.lead_id = pi.lead_id
 and s.branch_id = pi.branch_id
 and s.currency::text = pi.currency
 and s.legacy_source = 'payment_installments'
where pi.amount > 0
  and not exists (
    select 1
    from public.finance_installments fi
    where fi.legacy_installment_id = pi.id
  );

insert into public.finance_payments (
  branch_id, sale_id, lead_id, account_id, payment_method_id, paid_at, amount, currency,
  fx_rate_to_try, status, notes, idempotency_key, legacy_installment_id
)
select
  pi.branch_id,
  fi.sale_id,
  pi.lead_id,
  acc.id,
  pm.id,
  case
    when pi.paid_at ~ '^\d{4}' then pi.paid_at::timestamptz
    else coalesce(pi.created_at, now())
  end,
  round(pi.amount::numeric, 2)::numeric(14, 2),
  pi.currency::public.finance_currency,
  1,
  'posted',
  'legacy backfill from payment_installments.id=' || pi.id::text,
  'legacy-payment-installment:' || pi.id::text,
  pi.id
from public.payment_installments pi
join public.finance_installments fi on fi.legacy_installment_id = pi.id
join public.finance_accounts acc
  on acc.branch_id = pi.branch_id
 and acc.account_type = 'cash'
 and acc.currency::text = 'TRY'
join lateral (
  select m.id
  from public.finance_payment_methods m
  where m.code = 'cash'
  limit 1
) pm on true
where pi.is_paid
  and pi.amount > 0
  and not exists (
    select 1
    from public.finance_payments p
    where p.legacy_installment_id = pi.id
       or p.idempotency_key = 'legacy-payment-installment:' || pi.id::text
  )
  and acc.id = (
    select a.id
    from public.finance_accounts a
    where a.branch_id = pi.branch_id
      and a.account_type = 'cash'
      and a.currency::text = 'TRY'
    order by a.created_at, a.id
    limit 1
  );

insert into public.finance_payment_allocations (payment_id, installment_id, amount)
select p.id, fi.id, p.amount
from public.finance_payments p
join public.finance_installments fi on fi.legacy_installment_id = p.legacy_installment_id
where p.legacy_installment_id is not null
  and not exists (
    select 1
    from public.finance_payment_allocations a
    where a.payment_id = p.id
      and a.installment_id = fi.id
  );

insert into public.finance_transactions (
  branch_id, account_id, occurred_at, entry_type, amount, currency, fx_rate_to_try,
  lead_id, sale_id, payment_id, description
)
select
  p.branch_id,
  p.account_id,
  p.paid_at,
  'payment_in',
  p.amount,
  p.currency,
  p.fx_rate_to_try,
  p.lead_id,
  p.sale_id,
  p.id,
  p.notes
from public.finance_payments p
where p.legacy_installment_id is not null
  and not exists (
    select 1
    from public.finance_transactions t
    where t.payment_id = p.id
      and t.entry_type = 'payment_in'
  );

insert into public.finance_audit_logs (
  branch_id, actor_name, action, entity_type, entity_id, new_values
)
select
  s.branch_id,
  'system',
  'sale.legacy_backfill',
  'finance_sales',
  s.id::text,
  jsonb_build_object(
    'legacy_source', s.legacy_source,
    'net_amount', s.net_amount,
    'currency', s.currency
  )
from public.finance_sales s
where s.legacy_source = 'payment_installments'
  and not exists (
    select 1
    from public.finance_audit_logs a
    where a.entity_type = 'finance_sales'
      and a.entity_id = s.id::text
      and a.action = 'sale.legacy_backfill'
  );
