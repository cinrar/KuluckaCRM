-- Canlı güncelleme: CRM ve finans tablolarını realtime yayına al.
-- RLS SELECT politikaları hangi satır olaylarının istemciye gideceğini zaten sınırlar.
-- REPLICA IDENTITY FULL, RLS altında UPDATE/DELETE olaylarının iletilmesi için gerekli.

do $$
declare
  t text;
  tables text[] := array[
    'leads',
    'tasks',
    'application_checklist_items',
    'scholarships',
    'payment_installments',
    'communication_logs',
    'document_attachments',
    'student_notes',
    'student_note_attachments',
    'activity_logs',
    'profiles',
    'branches',
    'app_settings',
    'finance_services',
    'finance_payment_methods',
    'finance_expense_categories',
    'finance_accounts',
    'finance_sales',
    'finance_sale_items',
    'finance_installments',
    'finance_payments',
    'finance_payment_allocations',
    'finance_refunds',
    'finance_refund_allocations',
    'finance_expenses',
    'finance_transactions',
    'finance_audit_logs'
  ];
begin
  foreach t in array tables loop
    execute format('alter table public.%I replica identity full', t);

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
