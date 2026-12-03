-- Faz 1: Finans helper, trigger ve security definer RPC

create or replace function public.finance_is_ops()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and is_active = true
      and role in ('admin', 'branch_manager')
  );
$$;

create or replace function public.finance_internal_enabled()
returns boolean
language sql
stable
set search_path = public
as $$
  -- JWT istemcisi GUC ile bu bayrağı açamaz; ledger yazımı postgres/service_role (RPC/migration) ile sınırlıdır.
  select current_user not in ('authenticated', 'anon');
$$;

create or replace function public.finance_require_profile()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
begin
  select * into rec from public.profiles where id = auth.uid() and is_active = true;
  if rec.id is null then
    raise exception 'Finans işlemi için aktif oturum gerekli.';
  end if;
  return rec;
end;
$$;

create or replace function public.finance_assert_ops()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
begin
  rec := public.finance_require_profile();
  if rec.role not in ('admin', 'branch_manager') then
    raise exception 'Bu finans işlemi yalnızca yönetici ve şube yöneticisi içindir.';
  end if;
  if rec.role = 'branch_manager' and rec.branch_id is null then
    raise exception 'Şube yöneticisine şube atanmamış.';
  end if;
  return rec;
end;
$$;

create or replace function public.finance_assert_branch_access(p_branch_id uuid)
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
begin
  rec := public.finance_assert_ops();
  if rec.role = 'admin' then
    return rec;
  end if;
  if p_branch_id is null or p_branch_id is distinct from rec.branch_id then
    raise exception 'Bu şubenin finans kayıtlarına erişiminiz yok.';
  end if;
  return rec;
end;
$$;

create or replace function public.finance_teacher_can_read_lead(p_lead_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.leads l
    join public.profiles p on p.id = auth.uid() and p.is_active = true
    where l.id = p_lead_id
      and p.role = 'teacher'
      and l.assigned_teacher_id = p.id
      and l.branch_id is not distinct from p.branch_id
  );
$$;

create or replace function public.finance_can_read_lead(p_lead_id bigint)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  lead_branch uuid;
begin
  rec := public.finance_require_profile();
  select l.branch_id into lead_branch from public.leads l where l.id = p_lead_id;
  if lead_branch is null and not exists (select 1 from public.leads where id = p_lead_id) then
    return false;
  end if;
  if rec.role = 'admin' then
    return true;
  end if;
  if rec.role = 'branch_manager' then
    return lead_branch is not distinct from rec.branch_id;
  end if;
  return public.finance_teacher_can_read_lead(p_lead_id);
end;
$$;

create or replace function public.finance_write_audit(
  p_branch_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_old jsonb default null,
  p_new jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  actor_name text := 'system';
begin
  select * into rec from public.profiles where id = auth.uid() and is_active = true;
  if rec.id is not null then
    actor_name := rec.display_name;
  end if;
  insert into public.finance_audit_logs (
    branch_id, actor_id, actor_name, action, entity_type, entity_id, old_values, new_values
  ) values (
    p_branch_id, rec.id, actor_name, p_action, p_entity_type, p_entity_id, p_old, p_new
  );
end;
$$;

create or replace function public.finance_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists finance_services_touch on public.finance_services;
create trigger finance_services_touch
  before update on public.finance_services
  for each row execute function public.finance_touch_updated_at();

drop trigger if exists finance_accounts_touch on public.finance_accounts;
create trigger finance_accounts_touch
  before update on public.finance_accounts
  for each row execute function public.finance_touch_updated_at();

drop trigger if exists finance_sales_touch on public.finance_sales;
create trigger finance_sales_touch
  before update on public.finance_sales
  for each row execute function public.finance_touch_updated_at();

create or replace function public.finance_prevent_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Finansal kayıtlar fiziksel olarak silinemez. İptal/reversal kullanın.';
end;
$$;

drop trigger if exists finance_payments_no_delete on public.finance_payments;
create trigger finance_payments_no_delete
  before delete on public.finance_payments
  for each row execute function public.finance_prevent_delete();

drop trigger if exists finance_refunds_no_delete on public.finance_refunds;
create trigger finance_refunds_no_delete
  before delete on public.finance_refunds
  for each row execute function public.finance_prevent_delete();

drop trigger if exists finance_expenses_no_delete on public.finance_expenses;
create trigger finance_expenses_no_delete
  before delete on public.finance_expenses
  for each row execute function public.finance_prevent_delete();

drop trigger if exists finance_transactions_no_delete on public.finance_transactions;
create trigger finance_transactions_no_delete
  before delete on public.finance_transactions
  for each row execute function public.finance_prevent_delete();

drop trigger if exists finance_allocations_no_delete on public.finance_payment_allocations;
create trigger finance_allocations_no_delete
  before delete on public.finance_payment_allocations
  for each row execute function public.finance_prevent_delete();

create or replace function public.finance_protect_confirmed_sale()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Satış kayıtları silinemez.';
  end if;

  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' and not public.finance_internal_enabled() then
      raise exception 'Satış yalnızca taslak olarak oluşturulabilir.';
    end if;
    if new.currency = 'TRY' and new.fx_rate_to_try is distinct from 1 then
      new.fx_rate_to_try := 1;
    end if;
    return new;
  end if;

  if old.status = 'confirmed' then
    if new.list_amount is distinct from old.list_amount
      or new.discount_amount is distinct from old.discount_amount
      or new.discount_percent is distinct from old.discount_percent
      or new.currency is distinct from old.currency
      or new.fx_rate_to_try is distinct from old.fx_rate_to_try
      or new.branch_id is distinct from old.branch_id
      or new.lead_id is distinct from old.lead_id
    then
      raise exception 'Onaylı satışın tutarı, kuru veya tarafları değiştirilemez.';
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

drop trigger if exists finance_sales_protect on public.finance_sales;
create trigger finance_sales_protect
  before insert or update or delete on public.finance_sales
  for each row execute function public.finance_protect_confirmed_sale();

create or replace function public.finance_protect_sale_items()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  sale_status text;
begin
  select status into sale_status
  from public.finance_sales
  where id = coalesce(new.sale_id, old.sale_id);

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

drop trigger if exists finance_sale_items_protect on public.finance_sale_items;
create trigger finance_sale_items_protect
  before insert or update or delete on public.finance_sale_items
  for each row execute function public.finance_protect_sale_items();

create or replace function public.finance_enforce_account_branch()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  acc_branch uuid;
  acc_active boolean;
  acc_currency text;
begin
  select branch_id, is_active, currency::text
    into acc_branch, acc_active, acc_currency
  from public.finance_accounts
  where id = new.account_id;

  if acc_branch is null then
    raise exception 'Finans hesabı bulunamadı.';
  end if;
  if acc_branch is distinct from new.branch_id then
    raise exception 'Farklı şubenin kasa/banka hesabına işlem yapılamaz.';
  end if;
  if acc_active is not true and tg_op = 'INSERT' then
    raise exception 'Pasif hesaba işlem yapılamaz.';
  end if;
  if acc_currency is distinct from new.currency::text then
    raise exception 'İşlem para birimi hesap para birimi ile aynı olmalıdır.';
  end if;
  return new;
end;
$$;

drop trigger if exists finance_payments_account_branch on public.finance_payments;
create trigger finance_payments_account_branch
  before insert or update of account_id, branch_id, currency on public.finance_payments
  for each row execute function public.finance_enforce_account_branch();

drop trigger if exists finance_refunds_account_branch on public.finance_refunds;
create trigger finance_refunds_account_branch
  before insert or update of account_id, branch_id, currency on public.finance_refunds
  for each row execute function public.finance_enforce_account_branch();

drop trigger if exists finance_expenses_account_branch on public.finance_expenses;
create trigger finance_expenses_account_branch
  before insert or update of account_id, branch_id, currency on public.finance_expenses
  for each row execute function public.finance_enforce_account_branch();

drop trigger if exists finance_tx_account_branch on public.finance_transactions;
create trigger finance_tx_account_branch
  before insert or update of account_id, branch_id, currency on public.finance_transactions
  for each row execute function public.finance_enforce_account_branch();

create or replace function public.finance_lock_account_branch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.branch_id is distinct from old.branch_id then
    raise exception 'Hesabın şubesi değiştirilemez.';
  end if;
  if new.currency is distinct from old.currency then
    raise exception 'Hesabın para birimi değiştirilemez.';
  end if;
  if new.opening_balance is distinct from old.opening_balance
    or new.opening_balance_at is distinct from old.opening_balance_at then
    if exists (select 1 from public.finance_transactions t where t.account_id = old.id) then
      raise exception 'Hareketi olan hesabın açılış bakiyesi değiştirilemez.';
    end if;
    if not public.finance_is_ops() then
      raise exception 'Açılış bakiyesini yalnızca yöneticiler değiştirebilir.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_accounts_lock_branch on public.finance_accounts;
create trigger finance_accounts_lock_branch
  before update on public.finance_accounts
  for each row execute function public.finance_lock_account_branch();

create or replace function public.finance_block_client_ledger_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.finance_internal_enabled() then
    raise exception 'Bu finans hareketi yalnızca sunucu RPC ile kaydedilebilir.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_payments_rpc_only on public.finance_payments;
create trigger finance_payments_rpc_only
  before insert or update on public.finance_payments
  for each row execute function public.finance_block_client_ledger_write();

drop trigger if exists finance_refunds_rpc_only on public.finance_refunds;
create trigger finance_refunds_rpc_only
  before insert or update on public.finance_refunds
  for each row execute function public.finance_block_client_ledger_write();

drop trigger if exists finance_expenses_rpc_only on public.finance_expenses;
create trigger finance_expenses_rpc_only
  before insert or update on public.finance_expenses
  for each row execute function public.finance_block_client_ledger_write();

drop trigger if exists finance_tx_rpc_only on public.finance_transactions;
create trigger finance_tx_rpc_only
  before insert or update on public.finance_transactions
  for each row execute function public.finance_block_client_ledger_write();

drop trigger if exists finance_alloc_rpc_only on public.finance_payment_allocations;
create trigger finance_alloc_rpc_only
  before insert or update on public.finance_payment_allocations
  for each row execute function public.finance_block_client_ledger_write();

drop trigger if exists finance_installments_rpc_only on public.finance_installments;
create trigger finance_installments_rpc_only
  before insert or update on public.finance_installments
  for each row execute function public.finance_block_client_ledger_write();

drop trigger if exists finance_installments_no_delete on public.finance_installments;
create trigger finance_installments_no_delete
  before delete on public.finance_installments
  for each row execute function public.finance_prevent_delete();

drop trigger if exists finance_audit_rpc_only on public.finance_audit_logs;
create trigger finance_audit_rpc_only
  before insert or update or delete on public.finance_audit_logs
  for each row execute function public.finance_block_client_ledger_write();

create or replace function public.finance_enforce_sale_party()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  sale_branch uuid;
  sale_lead bigint;
  sale_currency text;
begin
  select branch_id, lead_id, currency::text
    into sale_branch, sale_lead, sale_currency
  from public.finance_sales
  where id = new.sale_id;

  if sale_branch is null then
    raise exception 'Satış bulunamadı.';
  end if;
  if new.branch_id is distinct from sale_branch then
    raise exception 'Kayıt şubesi satış şubesi ile aynı olmalıdır.';
  end if;
  if tg_table_name in ('finance_installments', 'finance_payments', 'finance_refunds') then
    if new.lead_id is distinct from sale_lead then
      raise exception 'Kayıt adayı satış adayı ile aynı olmalıdır.';
    end if;
    if new.currency::text is distinct from sale_currency then
      raise exception 'Kayıt para birimi satış para birimi ile aynı olmalıdır.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_sale_items_party on public.finance_sale_items;
create trigger finance_sale_items_party
  before insert or update of sale_id, branch_id on public.finance_sale_items
  for each row execute function public.finance_enforce_sale_party();

drop trigger if exists finance_installments_party on public.finance_installments;
create trigger finance_installments_party
  before insert or update of sale_id, branch_id, lead_id, currency on public.finance_installments
  for each row execute function public.finance_enforce_sale_party();

drop trigger if exists finance_payments_party on public.finance_payments;
create trigger finance_payments_party
  before insert or update of sale_id, branch_id, lead_id, currency on public.finance_payments
  for each row execute function public.finance_enforce_sale_party();

drop trigger if exists finance_refunds_party on public.finance_refunds;
create trigger finance_refunds_party
  before insert or update of sale_id, branch_id, lead_id, currency on public.finance_refunds
  for each row execute function public.finance_enforce_sale_party();

create or replace function public.finance_protect_posted_row()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status = 'posted' and new.status = 'posted' then
    if new.amount is distinct from old.amount
      or new.currency is distinct from old.currency
      or new.fx_rate_to_try is distinct from old.fx_rate_to_try
      or new.account_id is distinct from old.account_id
      or new.branch_id is distinct from old.branch_id
    then
      raise exception 'Posted finansal kaydın tutarı, kuru veya hesabı değiştirilemez. Reverse kullanın.';
    end if;
  end if;
  if old.status = 'cancelled' and new.status is distinct from 'cancelled' then
    raise exception 'İptal edilmiş kayıt yeniden açılamaz.';
  end if;
  return new;
end;
$$;

drop trigger if exists finance_payments_protect_posted on public.finance_payments;
create trigger finance_payments_protect_posted
  before update on public.finance_payments
  for each row execute function public.finance_protect_posted_row();

drop trigger if exists finance_refunds_protect_posted on public.finance_refunds;
create trigger finance_refunds_protect_posted
  before update on public.finance_refunds
  for each row execute function public.finance_protect_posted_row();

drop trigger if exists finance_expenses_protect_posted on public.finance_expenses;
create trigger finance_expenses_protect_posted
  before update on public.finance_expenses
  for each row execute function public.finance_protect_posted_row();

create or replace function public.finance_lock_fx_try()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.currency::text = 'TRY' then
    new.fx_rate_to_try := 1;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_payments_lock_fx on public.finance_payments;
create trigger finance_payments_lock_fx
  before insert or update of currency, fx_rate_to_try on public.finance_payments
  for each row execute function public.finance_lock_fx_try();

drop trigger if exists finance_refunds_lock_fx on public.finance_refunds;
create trigger finance_refunds_lock_fx
  before insert or update of currency, fx_rate_to_try on public.finance_refunds
  for each row execute function public.finance_lock_fx_try();

drop trigger if exists finance_expenses_lock_fx on public.finance_expenses;
create trigger finance_expenses_lock_fx
  before insert or update of currency, fx_rate_to_try on public.finance_expenses
  for each row execute function public.finance_lock_fx_try();

drop trigger if exists finance_tx_lock_fx on public.finance_transactions;
create trigger finance_tx_lock_fx
  before insert or update of currency, fx_rate_to_try on public.finance_transactions
  for each row execute function public.finance_lock_fx_try();

create or replace function public.finance_installment_remaining(p_installment_id bigint)
returns numeric
language sql
stable
set search_path = public
as $$
  select i.expected_amount - coalesce((
    select sum(a.amount)
    from public.finance_payment_allocations a
    join public.finance_payments p on p.id = a.payment_id
    where a.installment_id = i.id
      and p.status = 'posted'
  ), 0)
  from public.finance_installments i
  where i.id = p_installment_id;
$$;

create or replace function public.finance_sale_collected(p_sale_id bigint)
returns numeric
language sql
stable
set search_path = public
as $$
  select coalesce((
    select sum(p.amount)
    from public.finance_payments p
    where p.sale_id = p_sale_id and p.status = 'posted'
  ), 0);
$$;

create or replace function public.finance_sale_refunded(p_sale_id bigint)
returns numeric
language sql
stable
set search_path = public
as $$
  select coalesce((
    select sum(r.amount)
    from public.finance_refunds r
    where r.sale_id = p_sale_id and r.status = 'posted'
  ), 0);
$$;
