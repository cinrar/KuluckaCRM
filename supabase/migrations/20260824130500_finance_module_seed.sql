-- Faz 1 seed: yöntem, gider kalemi, hizmet kataloğu, şube kasa/banka/POS
-- Idempotent (code / branch+name unique)

insert into public.finance_payment_methods (code, name, sort_order)
values
  ('cash', 'Nakit', 10),
  ('transfer', 'Havale / EFT', 20),
  ('card', 'Kredi Kartı', 30),
  ('pos', 'POS', 40),
  ('other', 'Diğer', 90)
on conflict (code) do nothing;

insert into public.finance_expense_categories (code, name, sort_order)
values
  ('rent', 'Kira', 10),
  ('salary', 'Maaş / Personel', 20),
  ('utility', 'Fatura / Aidat', 30),
  ('marketing', 'Pazarlama', 40),
  ('travel', 'Ulaşım / Konaklama', 50),
  ('office', 'Ofis / Sarf', 60),
  ('tax', 'Vergi / Harç', 70),
  ('other', 'Diğer', 90)
on conflict (code) do nothing;

insert into public.finance_services (code, name, description, default_price, default_currency, sort_order)
values
  ('uk_package', 'İngiltere Eğitim Paketi', 'Eğitim danışmanlığı paket satışı', 0, 'TRY', 10),
  ('visa', 'Vize Danışmanlığı', '', 0, 'TRY', 20),
  ('counseling', 'Eğitim Danışmanlığı', '', 0, 'TRY', 30),
  ('language', 'Dil Eğitimi', '', 0, 'TRY', 40),
  ('application', 'Başvuru Hizmeti', '', 0, 'TRY', 50)
on conflict (code) do nothing;

insert into public.finance_accounts (branch_id, name, account_type, currency, opening_balance, opening_balance_at, is_active)
select b.id, b.name || ' Kasa', 'cash', 'TRY', 0, current_date, true
from public.branches b
on conflict (branch_id, name) do nothing;

insert into public.finance_accounts (branch_id, name, account_type, currency, opening_balance, opening_balance_at, is_active)
select b.id, b.name || ' Banka', 'bank', 'TRY', 0, current_date, true
from public.branches b
on conflict (branch_id, name) do nothing;

insert into public.finance_accounts (branch_id, name, account_type, currency, opening_balance, opening_balance_at, is_active)
select b.id, b.name || ' POS', 'pos', 'TRY', 0, current_date, true
from public.branches b
on conflict (branch_id, name) do nothing;
