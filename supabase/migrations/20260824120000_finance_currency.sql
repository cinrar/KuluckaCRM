-- Live FX support for finance records
alter table public.payment_installments
  add column if not exists currency text not null default 'TRY';

alter table public.scholarships
  add column if not exists currency text not null default 'TRY';

alter table public.payment_installments
  drop constraint if exists payment_installments_currency_check;

alter table public.payment_installments
  add constraint payment_installments_currency_check
  check (currency in ('TRY', 'USD', 'EUR', 'GBP'));

alter table public.scholarships
  drop constraint if exists scholarships_currency_check;

alter table public.scholarships
  add constraint scholarships_currency_check
  check (currency in ('TRY', 'USD', 'EUR', 'GBP'));
