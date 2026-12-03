-- Eksik çöp RPC'leri: soft_delete_finance_sale / restore_finance_sale.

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

notify pgrst, 'reload schema';
