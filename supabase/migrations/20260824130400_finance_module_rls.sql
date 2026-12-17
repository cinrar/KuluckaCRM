-- Faz 1: RLS + GRANT/REVOKE
-- Teacher finans tablolarını okuyamaz; özet yalnızca get_lead_finance_summary RPC.
-- Ledger yazımı authenticated'a kapalı; kritik işlemler security definer RPC.

alter table public.finance_services enable row level security;
alter table public.finance_payment_methods enable row level security;
alter table public.finance_expense_categories enable row level security;
alter table public.finance_accounts enable row level security;
alter table public.finance_sales enable row level security;
alter table public.finance_sale_items enable row level security;
alter table public.finance_installments enable row level security;
alter table public.finance_payments enable row level security;
alter table public.finance_payment_allocations enable row level security;
alter table public.finance_refunds enable row level security;
alter table public.finance_expenses enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.finance_audit_logs enable row level security;

revoke all on table public.finance_services from public, anon, authenticated;
revoke all on table public.finance_payment_methods from public, anon, authenticated;
revoke all on table public.finance_expense_categories from public, anon, authenticated;
revoke all on table public.finance_accounts from public, anon, authenticated;
revoke all on table public.finance_sales from public, anon, authenticated;
revoke all on table public.finance_sale_items from public, anon, authenticated;
revoke all on table public.finance_installments from public, anon, authenticated;
revoke all on table public.finance_payments from public, anon, authenticated;
revoke all on table public.finance_payment_allocations from public, anon, authenticated;
revoke all on table public.finance_refunds from public, anon, authenticated;
revoke all on table public.finance_expenses from public, anon, authenticated;
revoke all on table public.finance_transactions from public, anon, authenticated;
revoke all on table public.finance_audit_logs from public, anon, authenticated;
revoke all on table public.finance_legacy_validation from public, anon, authenticated;

grant select on table public.finance_services to authenticated;
grant select, insert, update on table public.finance_services to authenticated;

grant select on table public.finance_payment_methods to authenticated;
grant select, insert, update on table public.finance_payment_methods to authenticated;

grant select on table public.finance_expense_categories to authenticated;
grant select, insert, update on table public.finance_expense_categories to authenticated;

grant select, insert, update on table public.finance_accounts to authenticated;
grant select, insert, update on table public.finance_sales to authenticated;
grant select, insert, update, delete on table public.finance_sale_items to authenticated;

grant select on table public.finance_installments to authenticated;
grant select on table public.finance_payments to authenticated;
grant select on table public.finance_payment_allocations to authenticated;
grant select on table public.finance_refunds to authenticated;
grant select on table public.finance_expenses to authenticated;
grant select on table public.finance_transactions to authenticated;
grant select on table public.finance_audit_logs to authenticated;

grant select on table public.finance_account_balances to authenticated;
grant select on table public.finance_installment_balances to authenticated;
grant select on table public.finance_sale_balances to authenticated;
-- finance_legacy_validation yalnızca get_finance_legacy_validation RPC (ops)

grant all on table public.finance_services to service_role;
grant all on table public.finance_payment_methods to service_role;
grant all on table public.finance_expense_categories to service_role;
grant all on table public.finance_accounts to service_role;
grant all on table public.finance_sales to service_role;
grant all on table public.finance_sale_items to service_role;
grant all on table public.finance_installments to service_role;
grant all on table public.finance_payments to service_role;
grant all on table public.finance_payment_allocations to service_role;
grant all on table public.finance_refunds to service_role;
grant all on table public.finance_expenses to service_role;
grant all on table public.finance_transactions to service_role;
grant all on table public.finance_audit_logs to service_role;

-- Lookup / hesap / satış: yalnızca admin + branch_manager
drop policy if exists finance_services_select on public.finance_services;
create policy finance_services_select on public.finance_services
  for select to authenticated
  using (
    public.finance_is_ops()
    and (branch_id is null or public.can_access_branch(branch_id))
  );

drop policy if exists finance_services_write on public.finance_services;
create policy finance_services_insert on public.finance_services
  for insert to authenticated
  with check (
    public.finance_is_ops()
    and (
      public.is_admin()
      or (branch_id is not null and public.can_access_branch(branch_id))
    )
  );

create policy finance_services_update on public.finance_services
  for update to authenticated
  using (
    public.finance_is_ops()
    and (branch_id is null or public.can_access_branch(branch_id))
  )
  with check (
    public.finance_is_ops()
    and (
      public.is_admin()
      or (branch_id is not null and public.can_access_branch(branch_id))
    )
  );

drop policy if exists finance_methods_select on public.finance_payment_methods;
create policy finance_methods_select on public.finance_payment_methods
  for select to authenticated
  using (public.finance_is_ops());

drop policy if exists finance_methods_write on public.finance_payment_methods;
create policy finance_methods_insert on public.finance_payment_methods
  for insert to authenticated
  with check (public.is_admin());

create policy finance_methods_update on public.finance_payment_methods
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists finance_categories_select on public.finance_expense_categories;
create policy finance_categories_select on public.finance_expense_categories
  for select to authenticated
  using (public.finance_is_ops());

create policy finance_categories_insert on public.finance_expense_categories
  for insert to authenticated
  with check (public.is_admin());

create policy finance_categories_update on public.finance_expense_categories
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists finance_accounts_select on public.finance_accounts;
create policy finance_accounts_select on public.finance_accounts
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_accounts_insert on public.finance_accounts
  for insert to authenticated
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_accounts_update on public.finance_accounts
  for update to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id))
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

drop policy if exists finance_sales_select on public.finance_sales;
create policy finance_sales_select on public.finance_sales
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_sales_insert on public.finance_sales
  for insert to authenticated
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_sales_update on public.finance_sales
  for update to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id))
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

drop policy if exists finance_sale_items_select on public.finance_sale_items;
create policy finance_sale_items_select on public.finance_sale_items
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_sale_items_insert on public.finance_sale_items
  for insert to authenticated
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_sale_items_update on public.finance_sale_items
  for update to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id))
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_sale_items_delete on public.finance_sale_items
  for delete to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

-- Ledger: teacher dahil istemci yazamaz (GRANT yok). Ops SELECT şube bazlı.
create policy finance_installments_select on public.finance_installments
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_payments_select on public.finance_payments
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_allocations_select on public.finance_payment_allocations
  for select to authenticated
  using (
    exists (
      select 1
      from public.finance_payments p
      where p.id = payment_id
        and public.finance_is_ops()
        and public.can_access_branch(p.branch_id)
    )
  );

create policy finance_refunds_select on public.finance_refunds
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_expenses_select on public.finance_expenses
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_transactions_select on public.finance_transactions
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy finance_audit_select on public.finance_audit_logs
  for select to authenticated
  using (public.finance_is_ops() and (branch_id is null or public.can_access_branch(branch_id)));

-- Eski tablo: teacher yazamaz; ops yönetir; teacher yalnızca kendi adayını okur
drop policy if exists payments_all on public.payment_installments;

drop policy if exists payments_select_ops on public.payment_installments;
create policy payments_select_ops on public.payment_installments
  for select to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

drop policy if exists payments_select_teacher on public.payment_installments;
create policy payments_select_teacher on public.payment_installments
  for select to authenticated
  using (public.finance_teacher_can_read_lead(lead_id));

drop policy if exists payments_write_ops on public.payment_installments;
create policy payments_insert_ops on public.payment_installments
  for insert to authenticated
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy payments_update_ops on public.payment_installments
  for update to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id))
  with check (public.finance_is_ops() and public.can_access_branch(branch_id));

create policy payments_delete_ops on public.payment_installments
  for delete to authenticated
  using (public.finance_is_ops() and public.can_access_branch(branch_id));

-- Fonksiyon hakları
revoke all on function public.finance_write_audit(uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.finance_assert_ops() from public, anon, authenticated;
revoke all on function public.finance_assert_branch_access(uuid) from public, anon, authenticated;
revoke all on function public.finance_require_profile() from public, anon, authenticated;

grant execute on function public.finance_is_ops() to authenticated;
grant execute on function public.finance_internal_enabled() to authenticated;
grant execute on function public.finance_teacher_can_read_lead(bigint) to authenticated;
grant execute on function public.finance_can_read_lead(bigint) to authenticated;
grant execute on function public.finance_installment_remaining(bigint) to authenticated;
grant execute on function public.finance_sale_collected(bigint) to authenticated;
grant execute on function public.finance_sale_refunded(bigint) to authenticated;

revoke execute on function public.finance_is_ops() from public, anon;
revoke execute on function public.finance_internal_enabled() from public, anon;
revoke execute on function public.finance_teacher_can_read_lead(bigint) from public, anon;
revoke execute on function public.finance_can_read_lead(bigint) from public, anon;
revoke execute on function public.finance_installment_remaining(bigint) from public, anon;
revoke execute on function public.finance_sale_collected(bigint) from public, anon;
revoke execute on function public.finance_sale_refunded(bigint) from public, anon;

grant execute on function public.confirm_finance_sale(bigint, jsonb) to authenticated;
grant execute on function public.cancel_finance_sale(bigint, text) to authenticated;
grant execute on function public.apply_finance_payment(bigint, uuid, numeric, text, numeric, uuid, timestamptz, text, text, jsonb) to authenticated;
grant execute on function public.reverse_finance_payment(bigint, text, text) to authenticated;
grant execute on function public.apply_finance_expense(uuid, uuid, uuid, date, numeric, text, numeric, text, text, text) to authenticated;
grant execute on function public.reverse_finance_expense(bigint, text, text) to authenticated;
grant execute on function public.apply_finance_refund(bigint, uuid, numeric, text, numeric, bigint, text, text) to authenticated;
grant execute on function public.reverse_finance_refund(bigint, text, text) to authenticated;
grant execute on function public.get_finance_account_balance(uuid) to authenticated;
grant execute on function public.get_lead_finance_summary(bigint) to authenticated;
grant execute on function public.get_finance_legacy_validation() to authenticated;

revoke all on function public.confirm_finance_sale(bigint, jsonb) from public, anon;
revoke all on function public.cancel_finance_sale(bigint, text) from public, anon;
revoke all on function public.apply_finance_payment(bigint, uuid, numeric, text, numeric, uuid, timestamptz, text, text, jsonb) from public, anon;
revoke all on function public.reverse_finance_payment(bigint, text, text) from public, anon;
revoke all on function public.apply_finance_expense(uuid, uuid, uuid, date, numeric, text, numeric, text, text, text) from public, anon;
revoke all on function public.reverse_finance_expense(bigint, text, text) from public, anon;
revoke all on function public.apply_finance_refund(bigint, uuid, numeric, text, numeric, bigint, text, text) from public, anon;
revoke all on function public.reverse_finance_refund(bigint, text, text) from public, anon;
revoke all on function public.get_finance_account_balance(uuid) from public, anon;
revoke all on function public.get_lead_finance_summary(bigint) from public, anon;
revoke all on function public.get_finance_legacy_validation() from public, anon;

do $$
declare
  seq_name text;
begin
  for seq_name in
    select sequencename
    from pg_sequences
    where schemaname = 'public'
      and sequencename like 'finance_%'
  loop
    execute format('grant usage, select on sequence public.%I to authenticated, service_role', seq_name);
  end loop;
end $$;
