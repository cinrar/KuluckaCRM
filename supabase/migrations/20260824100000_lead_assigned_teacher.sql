-- Sorumlu öğretmen ataması (opsiyonel hesap seçimi)

alter table public.leads
  add column if not exists assigned_teacher_id uuid references public.profiles (id) on delete set null;

create index if not exists idx_leads_assigned_teacher_id on public.leads (assigned_teacher_id);
