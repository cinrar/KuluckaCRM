-- MANUAL ROLLBACK ONLY. supabase db push / apply_migration ile çalıştırmayın.
-- Yeni finance_* nesnelerini kaldırır. public.payment_installments ASLA silinmez.
-- Eski payments RLS politikasını Faz 1 öncesine döndürür.

drop view if exists public.finance_legacy_validation;
drop view if exists public.finance_sale_balances;
drop view if exists public.finance_installment_balances;
drop view if exists public.finance_account_balances;

drop function if exists public.get_finance_legacy_validation();
drop function if exists public.get_lead_finance_summary(bigint);
drop function if exists public.get_finance_account_balance(uuid);
drop function if exists public.reverse_finance_refund(bigint, text, text);
drop function if exists public.apply_finance_refund(bigint, uuid, numeric, text, numeric, bigint, text, text);
drop function if exists public.reverse_finance_expense(bigint, text, text);
drop function if exists public.apply_finance_expense(uuid, uuid, uuid, date, numeric, text, numeric, text, text, text);
drop function if exists public.reverse_finance_payment(bigint, text, text);
drop function if exists public.apply_finance_payment(bigint, uuid, numeric, text, numeric, uuid, timestamptz, text, text, jsonb);
drop function if exists public.cancel_finance_sale(bigint, text);
drop function if exists public.confirm_finance_sale(bigint, jsonb);
drop function if exists public.finance_sale_refunded(bigint);
drop function if exists public.finance_sale_collected(bigint);
drop function if exists public.finance_installment_remaining(bigint);
drop function if exists public.finance_lock_fx_try();
drop function if exists public.finance_protect_posted_row();
drop function if exists public.finance_enforce_sale_party();
drop function if exists public.finance_block_client_ledger_write();
drop function if exists public.finance_lock_account_branch();
drop function if exists public.finance_enforce_account_branch();
drop function if exists public.finance_protect_sale_items();
drop function if exists public.finance_protect_confirmed_sale();
drop function if exists public.finance_prevent_delete();
drop function if exists public.finance_touch_updated_at();
drop function if exists public.finance_write_audit(uuid, text, text, text, jsonb, jsonb);
drop function if exists public.finance_can_read_lead(bigint);
drop function if exists public.finance_teacher_can_read_lead(bigint);
drop function if exists public.finance_assert_branch_access(uuid);
drop function if exists public.finance_assert_ops();
drop function if exists public.finance_require_profile();
drop function if exists public.finance_internal_enabled();
drop function if exists public.finance_is_ops();

drop table if exists public.finance_audit_logs;
drop table if exists public.finance_transactions;
drop table if exists public.finance_payment_allocations;
drop table if exists public.finance_refunds;
drop table if exists public.finance_payments;
drop table if exists public.finance_expenses;
drop table if exists public.finance_installments;
drop table if exists public.finance_sale_items;
drop table if exists public.finance_sales;
drop table if exists public.finance_accounts;
drop table if exists public.finance_expense_categories;
drop table if exists public.finance_payment_methods;
drop table if exists public.finance_services;

drop domain if exists public.finance_fx;
drop domain if exists public.finance_money;
drop domain if exists public.finance_currency;

drop policy if exists payments_select_ops on public.payment_installments;
drop policy if exists payments_select_teacher on public.payment_installments;
drop policy if exists payments_insert_ops on public.payment_installments;
drop policy if exists payments_update_ops on public.payment_installments;
drop policy if exists payments_delete_ops on public.payment_installments;

drop policy if exists payments_all on public.payment_installments;
create policy payments_all on public.payment_installments for all to authenticated
  using (public.can_access_branch(branch_id))
  with check (public.can_access_branch(branch_id));
