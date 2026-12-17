-- Faz 1: Kritik finans RPC (security definer)

create or replace function public.confirm_finance_sale(
  p_sale_id bigint,
  p_installments jsonb
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  sale public.finance_sales;
  inst jsonb;
  seq integer := 0;
  total public.finance_money := 0;
  due date;
  amt numeric;
  title text;
begin
  perform set_config('finance.internal', '1', true);
  select * into sale from public.finance_sales where id = p_sale_id for update;
  if sale.id is null then
    raise exception 'Satış bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(sale.branch_id);
  if sale.status is distinct from 'draft' then
    raise exception 'Yalnızca taslak satış onaylanabilir.';
  end if;
  if sale.net_amount <= 0 then
    raise exception 'Onay için net tutar 0''dan büyük olmalıdır.';
  end if;
  if p_installments is null or jsonb_typeof(p_installments) is distinct from 'array' or jsonb_array_length(p_installments) < 1 then
    raise exception 'Onay için en az bir taksit gerekir.';
  end if;

  for inst in select value from jsonb_array_elements(p_installments)
  loop
    seq := seq + 1;
    amt := (inst->>'expected_amount')::numeric;
    if amt is null or amt <= 0 then
      raise exception 'Taksit tutarı geçersiz.';
    end if;
    due := nullif(inst->>'due_date', '')::date;
    title := coalesce(nullif(inst->>'title', ''), seq || '. Taksit');
    total := total + amt;
    insert into public.finance_installments (
      sale_id, branch_id, lead_id, sequence, title, due_date, expected_amount, currency
    ) values (
      sale.id, sale.branch_id, sale.lead_id, seq, title, due, amt, sale.currency
    );
  end loop;

  if total is distinct from sale.net_amount then
    raise exception 'Taksit toplamı (%) net satışa (%) eşit olmalıdır.', total, sale.net_amount;
  end if;

  update public.finance_sales
  set status = 'confirmed'
  where id = sale.id;

  perform public.finance_write_audit(
    sale.branch_id, 'sale.confirm', 'finance_sales', sale.id::text, null,
    jsonb_build_object('net_amount', sale.net_amount, 'currency', sale.currency, 'installments', seq)
  );
  return sale.id;
end;
$$;

create or replace function public.cancel_finance_sale(
  p_sale_id bigint,
  p_reason text default ''
)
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
  if sale.status = 'cancelled' then
    return sale.id;
  end if;
  if exists (select 1 from public.finance_payments p where p.sale_id = sale.id and p.status = 'posted') then
    raise exception 'Tahsilatı olan satış iptal edilemez. Önce ödemeleri reverse edin.';
  end if;
  if exists (select 1 from public.finance_refunds r where r.sale_id = sale.id and r.status = 'posted') then
    raise exception 'İadesi olan satış iptal edilemez.';
  end if;

  update public.finance_sales
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = rec.id,
      cancel_reason = coalesce(p_reason, '')
  where id = sale.id;

  perform public.finance_write_audit(
    sale.branch_id, 'sale.cancel', 'finance_sales', sale.id::text,
    jsonb_build_object('status', sale.status),
    jsonb_build_object('status', 'cancelled', 'reason', coalesce(p_reason, ''))
  );
  return sale.id;
end;
$$;

create or replace function public.apply_finance_payment(
  p_sale_id bigint,
  p_account_id uuid,
  p_amount numeric,
  p_currency text,
  p_fx_rate_to_try numeric,
  p_payment_method_id uuid,
  p_paid_at timestamptz,
  p_notes text,
  p_idempotency_key text,
  p_allocations jsonb default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  sale public.finance_sales;
  acc public.finance_accounts;
  existing_id bigint;
  payment_id bigint;
  remaining numeric;
  alloc jsonb;
  inst_id bigint;
  alloc_amt numeric;
  alloc_total numeric := 0;
  inst_remaining numeric;
  fx numeric;
begin
  perform set_config('finance.internal', '1', true);
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'idempotency_key zorunludur.';
  end if;

  select id into existing_id from public.finance_payments where idempotency_key = p_idempotency_key;
  if existing_id is not null then
    return existing_id;
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Ödeme tutarı 0''dan büyük olmalıdır.';
  end if;

  select * into sale from public.finance_sales where id = p_sale_id for update;
  if sale.id is null then
    raise exception 'Satış bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(sale.branch_id);
  if sale.status is distinct from 'confirmed' then
    raise exception 'Ödeme yalnızca onaylı satışa uygulanır.';
  end if;

  select * into acc from public.finance_accounts where id = p_account_id;
  if acc.id is null or acc.is_active is not true then
    raise exception 'Geçerli bir kasa/banka hesabı seçin.';
  end if;
  if acc.branch_id is distinct from sale.branch_id then
    raise exception 'Farklı şubenin hesabına tahsilat yazılamaz.';
  end if;
  if p_currency is distinct from sale.currency::text or p_currency is distinct from acc.currency::text then
    raise exception 'Ödeme para birimi satış ve hesap ile aynı olmalıdır.';
  end if;

  fx := case when sale.currency::text = 'TRY' then 1 else coalesce(p_fx_rate_to_try, sale.fx_rate_to_try) end;
  if fx is null or fx <= 0 then
    raise exception 'Kur (fx_rate_to_try) kilitlenmeli ve 0''dan büyük olmalıdır.';
  end if;

  remaining := sale.net_amount
    - public.finance_sale_collected(sale.id)
    + public.finance_sale_refunded(sale.id);
  if p_amount > remaining then
    raise exception 'Ödeme kalan borçtan (%) büyük olamaz.', remaining;
  end if;

  insert into public.finance_payments (
    branch_id, sale_id, lead_id, account_id, payment_method_id, paid_at, amount,
    currency, fx_rate_to_try, status, notes, idempotency_key, created_by
  ) values (
    sale.branch_id, sale.id, sale.lead_id, acc.id, p_payment_method_id,
    coalesce(p_paid_at, now()), p_amount, sale.currency, fx, 'posted',
    coalesce(p_notes, ''), p_idempotency_key, rec.id
  ) returning id into payment_id;

  if p_allocations is not null and jsonb_typeof(p_allocations) = 'array' and jsonb_array_length(p_allocations) > 0 then
    for alloc in select value from jsonb_array_elements(p_allocations)
    loop
      inst_id := (alloc->>'installment_id')::bigint;
      alloc_amt := (alloc->>'amount')::numeric;
      if inst_id is null or alloc_amt is null or alloc_amt <= 0 then
        raise exception 'Taksit dağılımı geçersiz.';
      end if;
      if not exists (
        select 1 from public.finance_installments i
        where i.id = inst_id and i.sale_id = sale.id
      ) then
        raise exception 'Taksit bu satışa ait değil.';
      end if;
      inst_remaining := public.finance_installment_remaining(inst_id);
      if alloc_amt > inst_remaining then
        raise exception 'Taksit kalanından fazla dağıtım yapılamaz.';
      end if;
      insert into public.finance_payment_allocations (payment_id, installment_id, amount)
      values (payment_id, inst_id, alloc_amt);
      alloc_total := alloc_total + alloc_amt;
    end loop;
    if alloc_total is distinct from p_amount then
      raise exception 'Dağıtım toplamı ödeme tutarına eşit olmalıdır.';
    end if;
  else
    for inst_id, inst_remaining in
      select i.id, public.finance_installment_remaining(i.id)
      from public.finance_installments i
      where i.sale_id = sale.id
        and public.finance_installment_remaining(i.id) > 0
      order by i.due_date nulls last, i.sequence
    loop
      exit when alloc_total >= p_amount;
      alloc_amt := least(inst_remaining, p_amount - alloc_total);
      insert into public.finance_payment_allocations (payment_id, installment_id, amount)
      values (payment_id, inst_id, alloc_amt);
      alloc_total := alloc_total + alloc_amt;
    end loop;
    if alloc_total is distinct from p_amount then
      raise exception 'Açık taksit, ödeme tutarını karşılamıyor.';
    end if;
  end if;

  insert into public.finance_transactions (
    branch_id, account_id, occurred_at, entry_type, amount, currency, fx_rate_to_try,
    lead_id, sale_id, payment_id, description, created_by
  ) values (
    sale.branch_id, acc.id, coalesce(p_paid_at, now()), 'payment_in', p_amount, sale.currency, fx,
    sale.lead_id, sale.id, payment_id, coalesce(p_notes, 'Tahsilat'), rec.id
  );

  perform public.finance_write_audit(
    sale.branch_id, 'payment.create', 'finance_payments', payment_id::text, null,
    jsonb_build_object('sale_id', sale.id, 'amount', p_amount, 'currency', sale.currency, 'account_id', acc.id)
  );
  return payment_id;
exception
  when unique_violation then
    select id into existing_id from public.finance_payments where idempotency_key = p_idempotency_key;
    if existing_id is not null then
      return existing_id;
    end if;
    raise;
end;
$$;

create or replace function public.reverse_finance_payment(
  p_payment_id bigint,
  p_reason text,
  p_idempotency_key text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  pay public.finance_payments;
  existing_id bigint;
  tx public.finance_transactions;
begin
  perform set_config('finance.internal', '1', true);
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'idempotency_key zorunludur.';
  end if;

  select id into existing_id from public.finance_payments where cancel_idempotency_key = p_idempotency_key;
  if existing_id is not null then
    return existing_id;
  end if;

  select * into pay from public.finance_payments where id = p_payment_id for update;
  if pay.id is null then
    raise exception 'Ödeme bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(pay.branch_id);
  if pay.status = 'cancelled' then
    return pay.id;
  end if;
  if exists (select 1 from public.finance_refunds r where r.payment_id = pay.id and r.status = 'posted') then
    raise exception 'İadesi bulunan ödeme reverse edilemez. Önce iadeyi iptal edin.';
  end if;

  update public.finance_payments
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = rec.id,
      cancel_reason = coalesce(p_reason, ''),
      cancel_idempotency_key = p_idempotency_key
  where id = pay.id;

  select * into tx from public.finance_transactions
  where payment_id = pay.id and entry_type = 'payment_in';

  if tx.id is not null then
    insert into public.finance_transactions (
      branch_id, account_id, occurred_at, entry_type, amount, currency, fx_rate_to_try,
      lead_id, sale_id, payment_id, reversed_transaction_id, description, created_by
    ) values (
      pay.branch_id, pay.account_id, now(), 'reversal', -tx.amount, pay.currency, pay.fx_rate_to_try,
      pay.lead_id, pay.sale_id, pay.id, tx.id, coalesce(p_reason, 'Ödeme iptali'), rec.id
    );
  end if;

  perform public.finance_write_audit(
    pay.branch_id, 'payment.reverse', 'finance_payments', pay.id::text,
    jsonb_build_object('status', 'posted', 'amount', pay.amount),
    jsonb_build_object('status', 'cancelled', 'reason', coalesce(p_reason, ''))
  );
  return pay.id;
exception
  when unique_violation then
    select id into existing_id from public.finance_payments where cancel_idempotency_key = p_idempotency_key;
    if existing_id is not null then
      return existing_id;
    end if;
    raise;
end;
$$;

create or replace function public.apply_finance_expense(
  p_account_id uuid,
  p_category_id uuid,
  p_payment_method_id uuid,
  p_expense_date date,
  p_amount numeric,
  p_currency text,
  p_fx_rate_to_try numeric,
  p_description text,
  p_document_path text,
  p_idempotency_key text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  acc public.finance_accounts;
  existing_id bigint;
  expense_id bigint;
  fx numeric;
begin
  perform set_config('finance.internal', '1', true);
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'idempotency_key zorunludur.';
  end if;
  select id into existing_id from public.finance_expenses where idempotency_key = p_idempotency_key;
  if existing_id is not null then
    return existing_id;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Gider tutarı 0''dan büyük olmalıdır.';
  end if;

  select * into acc from public.finance_accounts where id = p_account_id;
  if acc.id is null or acc.is_active is not true then
    raise exception 'Geçerli bir kasa/banka hesabı seçin.';
  end if;
  rec := public.finance_assert_branch_access(acc.branch_id);
  if p_currency is distinct from acc.currency::text then
    raise exception 'Gider para birimi hesap ile aynı olmalıdır.';
  end if;
  fx := case when acc.currency::text = 'TRY' then 1 else p_fx_rate_to_try end;
  if fx is null or fx <= 0 then
    raise exception 'Kur kilitlenmeli ve 0''dan büyük olmalıdır.';
  end if;

  insert into public.finance_expenses (
    branch_id, account_id, category_id, payment_method_id, expense_date, amount,
    currency, fx_rate_to_try, description, document_path, status, idempotency_key, created_by
  ) values (
    acc.branch_id, acc.id, p_category_id, p_payment_method_id, coalesce(p_expense_date, current_date),
    p_amount, acc.currency, fx, coalesce(p_description, ''), coalesce(p_document_path, ''),
    'posted', p_idempotency_key, rec.id
  ) returning id into expense_id;

  insert into public.finance_transactions (
    branch_id, account_id, occurred_at, entry_type, amount, currency, fx_rate_to_try,
    expense_id, description, created_by
  ) values (
    acc.branch_id, acc.id, coalesce(p_expense_date, current_date)::timestamptz,
    'expense_out', -p_amount, acc.currency, fx, expense_id, coalesce(p_description, 'Gider'), rec.id
  );

  perform public.finance_write_audit(
    acc.branch_id, 'expense.create', 'finance_expenses', expense_id::text, null,
    jsonb_build_object('amount', p_amount, 'currency', acc.currency, 'account_id', acc.id)
  );
  return expense_id;
exception
  when unique_violation then
    select id into existing_id from public.finance_expenses where idempotency_key = p_idempotency_key;
    if existing_id is not null then
      return existing_id;
    end if;
    raise;
end;
$$;

create or replace function public.reverse_finance_expense(
  p_expense_id bigint,
  p_reason text,
  p_idempotency_key text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  exp public.finance_expenses;
  existing_id bigint;
  tx public.finance_transactions;
begin
  perform set_config('finance.internal', '1', true);
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'idempotency_key zorunludur.';
  end if;
  select id into existing_id from public.finance_expenses where cancel_idempotency_key = p_idempotency_key;
  if existing_id is not null then
    return existing_id;
  end if;

  select * into exp from public.finance_expenses where id = p_expense_id for update;
  if exp.id is null then
    raise exception 'Gider bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(exp.branch_id);
  if exp.status = 'cancelled' then
    return exp.id;
  end if;

  update public.finance_expenses
  set status = 'cancelled', cancelled_at = now(), cancelled_by = rec.id, cancel_reason = coalesce(p_reason, ''),
      cancel_idempotency_key = p_idempotency_key
  where id = exp.id;

  select * into tx from public.finance_transactions
  where expense_id = exp.id and entry_type = 'expense_out';

  if tx.id is not null then
    insert into public.finance_transactions (
      branch_id, account_id, occurred_at, entry_type, amount, currency, fx_rate_to_try,
      expense_id, reversed_transaction_id, description, created_by
    ) values (
      exp.branch_id, exp.account_id, now(), 'reversal', -tx.amount, exp.currency, exp.fx_rate_to_try,
      exp.id, tx.id, coalesce(p_reason, 'Gider iptali'), rec.id
    );
  end if;

  perform public.finance_write_audit(
    exp.branch_id, 'expense.reverse', 'finance_expenses', exp.id::text,
    jsonb_build_object('status', 'posted', 'amount', exp.amount),
    jsonb_build_object('status', 'cancelled')
  );
  return exp.id;
exception
  when unique_violation then
    select id into existing_id from public.finance_expenses where cancel_idempotency_key = p_idempotency_key;
    if existing_id is not null then
      return existing_id;
    end if;
    raise;
end;
$$;

create or replace function public.apply_finance_refund(
  p_sale_id bigint,
  p_account_id uuid,
  p_amount numeric,
  p_currency text,
  p_fx_rate_to_try numeric,
  p_payment_id bigint,
  p_notes text,
  p_idempotency_key text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  sale public.finance_sales;
  acc public.finance_accounts;
  existing_id bigint;
  refund_id bigint;
  collected numeric;
  refunded numeric;
  fx numeric;
begin
  perform set_config('finance.internal', '1', true);
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'idempotency_key zorunludur.';
  end if;
  select id into existing_id from public.finance_refunds where idempotency_key = p_idempotency_key;
  if existing_id is not null then
    return existing_id;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'İade tutarı 0''dan büyük olmalıdır.';
  end if;

  select * into sale from public.finance_sales where id = p_sale_id for update;
  if sale.id is null then
    raise exception 'Satış bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(sale.branch_id);
  if sale.status is distinct from 'confirmed' then
    raise exception 'İade yalnızca onaylı satışa uygulanır.';
  end if;

  select * into acc from public.finance_accounts where id = p_account_id;
  if acc.id is null or acc.branch_id is distinct from sale.branch_id or acc.is_active is not true then
    raise exception 'İade için aynı şubenin aktif hesabı gerekir.';
  end if;
  if p_currency is distinct from sale.currency::text or p_currency is distinct from acc.currency::text then
    raise exception 'İade para birimi satış ve hesap ile aynı olmalıdır.';
  end if;

  collected := public.finance_sale_collected(sale.id);
  refunded := public.finance_sale_refunded(sale.id);
  if p_amount > collected - refunded then
    raise exception 'İade, net tahsilatı aşamaz.';
  end if;
  if p_payment_id is not null and not exists (
    select 1 from public.finance_payments p
    where p.id = p_payment_id and p.sale_id = sale.id and p.status = 'posted'
  ) then
    raise exception 'İade bağlanan ödeme geçersiz.';
  end if;

  fx := case when sale.currency::text = 'TRY' then 1 else coalesce(p_fx_rate_to_try, sale.fx_rate_to_try) end;

  insert into public.finance_refunds (
    branch_id, sale_id, payment_id, lead_id, account_id, refunded_at, amount, currency,
    fx_rate_to_try, status, notes, idempotency_key, created_by
  ) values (
    sale.branch_id, sale.id, p_payment_id, sale.lead_id, acc.id, now(), p_amount, sale.currency,
    fx, 'posted', coalesce(p_notes, ''), p_idempotency_key, rec.id
  ) returning id into refund_id;

  insert into public.finance_transactions (
    branch_id, account_id, occurred_at, entry_type, amount, currency, fx_rate_to_try,
    lead_id, sale_id, refund_id, description, created_by
  ) values (
    sale.branch_id, acc.id, now(), 'refund_out', -p_amount, sale.currency, fx,
    sale.lead_id, sale.id, refund_id, coalesce(p_notes, 'İade'), rec.id
  );

  perform public.finance_write_audit(
    sale.branch_id, 'refund.create', 'finance_refunds', refund_id::text, null,
    jsonb_build_object('sale_id', sale.id, 'amount', p_amount)
  );
  return refund_id;
exception
  when unique_violation then
    select id into existing_id from public.finance_refunds where idempotency_key = p_idempotency_key;
    if existing_id is not null then
      return existing_id;
    end if;
    raise;
end;
$$;

create or replace function public.reverse_finance_refund(
  p_refund_id bigint,
  p_reason text,
  p_idempotency_key text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  ref public.finance_refunds;
  existing_id bigint;
  tx public.finance_transactions;
begin
  perform set_config('finance.internal', '1', true);
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'idempotency_key zorunludur.';
  end if;
  select id into existing_id from public.finance_refunds where cancel_idempotency_key = p_idempotency_key;
  if existing_id is not null then
    return existing_id;
  end if;

  select * into ref from public.finance_refunds where id = p_refund_id for update;
  if ref.id is null then
    raise exception 'İade bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(ref.branch_id);
  if ref.status = 'cancelled' then
    return ref.id;
  end if;

  update public.finance_refunds
  set status = 'cancelled', cancelled_at = now(), cancelled_by = rec.id, cancel_reason = coalesce(p_reason, ''),
      cancel_idempotency_key = p_idempotency_key
  where id = ref.id;

  select * into tx from public.finance_transactions
  where refund_id = ref.id and entry_type = 'refund_out';

  if tx.id is not null then
    insert into public.finance_transactions (
      branch_id, account_id, occurred_at, entry_type, amount, currency, fx_rate_to_try,
      lead_id, sale_id, refund_id, reversed_transaction_id, description, created_by
    ) values (
      ref.branch_id, ref.account_id, now(), 'reversal', -tx.amount, ref.currency, ref.fx_rate_to_try,
      ref.lead_id, ref.sale_id, ref.id, tx.id, coalesce(p_reason, 'İade iptali'), rec.id
    );
  end if;

  perform public.finance_write_audit(
    ref.branch_id, 'refund.reverse', 'finance_refunds', ref.id::text,
    jsonb_build_object('status', 'posted'), jsonb_build_object('status', 'cancelled')
  );
  return ref.id;
exception
  when unique_violation then
    select id into existing_id from public.finance_refunds where cancel_idempotency_key = p_idempotency_key;
    if existing_id is not null then
      return existing_id;
    end if;
    raise;
end;
$$;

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
  return acc.opening_balance + coalesce((
    select sum(t.amount)
    from public.finance_transactions t
    where t.account_id = acc.id
  ), 0);
end;
$$;

create or replace function public.get_lead_finance_summary(p_lead_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if p_lead_id is null or not public.finance_can_read_lead(p_lead_id) then
    raise exception 'Bu adayın finansal özetine erişiminiz yok.';
  end if;

  select jsonb_build_object(
    'lead_id', p_lead_id,
    'sales', coalesce((
      select jsonb_agg(sale_row order by sale_row->>'sale_date', sale_row->>'id')
      from (
        select jsonb_build_object(
          'id', s.id,
          'sale_date', s.sale_date,
          'status', s.status,
          'currency', s.currency,
          'list_amount', s.list_amount,
          'discount_amount', s.discount_amount,
          'net_amount', s.net_amount,
          'collected_amount', public.finance_sale_collected(s.id),
          'refunded_amount', public.finance_sale_refunded(s.id),
          'outstanding_amount', s.net_amount - public.finance_sale_collected(s.id) + public.finance_sale_refunded(s.id),
          'installments', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', i.id,
              'sequence', i.sequence,
              'title', i.title,
              'due_date', i.due_date,
              'expected_amount', i.expected_amount,
              'remaining_amount', public.finance_installment_remaining(i.id),
              'status', case
                when public.finance_installment_remaining(i.id) <= 0 then 'paid'
                when i.due_date is not null
                  and i.due_date < current_date
                  and public.finance_installment_remaining(i.id) > 0 then 'overdue'
                when public.finance_installment_remaining(i.id) < i.expected_amount then 'partial'
                else 'pending'
              end
            ) order by i.sequence)
            from public.finance_installments i
            where i.sale_id = s.id
          ), '[]'::jsonb)
        ) as sale_row
        from public.finance_sales s
        where s.lead_id = p_lead_id
      ) sales
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;
