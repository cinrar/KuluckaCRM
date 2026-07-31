-- Kulucka CRM cloud schema: multi-branch + RLS + storage metadata

create extension if not exists "pgcrypto";

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null default '',
  code text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  display_name text not null,
  role text not null check (role in ('admin', 'teacher')),
  branch_id uuid references public.branches (id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  branch_id uuid references public.branches (id) on delete cascade,
  updated_at timestamptz not null default now()
);

create table if not exists public.leads (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  full_name text not null,
  phone text not null,
  email text not null default '',
  parent_name text not null default '',
  student_level text not null default '',
  target_country text not null default '',
  program_type text not null,
  stage text not null default 'Kesfet',
  source text not null default 'Web Form',
  notes text not null default '',
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  merged_into_lead_id bigint references public.leads (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  title text not null,
  owner text not null default 'Yönetici',
  due_date text not null default '',
  is_done boolean not null default false,
  lead_id bigint references public.leads (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.application_checklist_items (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  lead_id bigint not null references public.leads (id) on delete cascade,
  title text not null,
  due_date text not null default '',
  is_done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.scholarships (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  lead_id bigint not null unique references public.leads (id) on delete cascade,
  scholarship_type text not null default 'Basari Bursu',
  scholarship_percent double precision not null default 0,
  scholarship_amount double precision not null default 0,
  status text not null default 'Degerlendirme',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_installments (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  lead_id bigint not null references public.leads (id) on delete cascade,
  title text not null,
  amount double precision not null default 0,
  due_date text not null default '',
  is_paid boolean not null default false,
  paid_at text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.communication_logs (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  lead_id bigint not null references public.leads (id) on delete cascade,
  channel text not null default 'Telefon',
  direction text not null default 'Giden',
  summary text not null,
  notes text not null default '',
  happened_at timestamptz not null default now(),
  next_follow_up_date text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.document_attachments (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  lead_id bigint not null references public.leads (id) on delete cascade,
  checklist_item_id bigint references public.application_checklist_items (id) on delete set null,
  title text not null,
  original_name text not null,
  storage_path text not null,
  mime_type text not null default '',
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.student_notes (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  lead_id bigint not null references public.leads (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  author_name text not null,
  title text not null,
  content text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.student_note_attachments (
  id bigserial primary key,
  branch_id uuid not null references public.branches (id) on delete cascade,
  note_id bigint not null references public.student_notes (id) on delete cascade,
  original_name text not null,
  storage_path text not null,
  mime_type text not null default '',
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id bigserial primary key,
  branch_id uuid references public.branches (id) on delete set null,
  actor text not null default 'Yönetici',
  entity_type text not null,
  entity_id bigint,
  lead_id bigint,
  lead_name text not null default '',
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_leads_branch on public.leads (branch_id);
create index if not exists idx_leads_stage on public.leads (stage);
create index if not exists idx_tasks_branch on public.tasks (branch_id);
create index if not exists idx_checklist_branch on public.application_checklist_items (branch_id);
create index if not exists idx_docs_branch on public.document_attachments (branch_id);
create index if not exists idx_notes_branch on public.student_notes (branch_id);
create index if not exists idx_comms_branch on public.communication_logs (branch_id);
create index if not exists idx_activity_branch on public.activity_logs (branch_id);

-- Helper functions for RLS
create or replace function public.current_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select *
  from public.profiles
  where id = auth.uid()
  limit 1;
$$;

create or replace function public.is_admin()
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
      and role = 'admin'
      and is_active = true
  );
$$;

create or replace function public.user_branch_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select branch_id
  from public.profiles
  where id = auth.uid()
  limit 1;
$$;

create or replace function public.can_access_branch(target_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or (
      target_branch is not null
      and target_branch = public.user_branch_id()
    );
$$;

-- Auto profile on signup (optional metadata)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, username, display_name, role, branch_id, is_active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'role', 'teacher'),
    nullif(new.raw_user_meta_data->>'branch_id', '')::uuid,
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Seed HQ branch
insert into public.branches (id, name, city, code)
values ('00000000-0000-4000-8000-000000000001', 'Merkez', 'İstanbul', 'HQ')
on conflict (code) do nothing;

insert into public.app_settings (key, value, branch_id)
values
  ('report_advisor_name', 'Kuluçka Danışman Ekibi', null),
  ('report_organization_name', 'Kuluçka Kariyer Hızlandırma Merkezi', null),
  ('report_signature_note', 'Her Adımda Yanında! - Onay ve İmza Alanı', null),
  ('report_logo_data_url', '', null),
  ('report_institution_tone', 'Kurumsal', null),
  ('ui_watermark_intensity', '45', null)
on conflict (key) do nothing;

alter table public.branches enable row level security;
alter table public.profiles enable row level security;
alter table public.app_settings enable row level security;
alter table public.leads enable row level security;
alter table public.tasks enable row level security;
alter table public.application_checklist_items enable row level security;
alter table public.scholarships enable row level security;
alter table public.payment_installments enable row level security;
alter table public.communication_logs enable row level security;
alter table public.document_attachments enable row level security;
alter table public.student_notes enable row level security;
alter table public.student_note_attachments enable row level security;
alter table public.activity_logs enable row level security;

-- Branches
create policy branches_select on public.branches for select to authenticated
  using (public.is_admin() or id = public.user_branch_id());
create policy branches_admin_all on public.branches for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Profiles
create policy profiles_select on public.profiles for select to authenticated
  using (public.is_admin() or id = auth.uid() or branch_id = public.user_branch_id());
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());
create policy profiles_admin_insert on public.profiles for insert to authenticated
  with check (public.is_admin());

-- Generic branch-scoped policies
create policy leads_select on public.leads for select to authenticated
  using (public.can_access_branch(branch_id));
create policy leads_insert on public.leads for insert to authenticated
  with check (public.can_access_branch(branch_id));
create policy leads_update on public.leads for update to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));
create policy leads_delete on public.leads for delete to authenticated
  using (public.is_admin());

create policy tasks_all on public.tasks for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy checklist_all on public.application_checklist_items for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy scholarships_all on public.scholarships for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy payments_all on public.payment_installments for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy communications_all on public.communication_logs for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy documents_all on public.document_attachments for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy notes_all on public.student_notes for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy note_attachments_all on public.student_note_attachments for all to authenticated
  using (public.can_access_branch(branch_id)) with check (public.can_access_branch(branch_id));

create policy activity_select on public.activity_logs for select to authenticated
  using (public.is_admin() or public.can_access_branch(branch_id));
create policy activity_insert on public.activity_logs for insert to authenticated
  with check (public.can_access_branch(branch_id) or public.is_admin());

create policy settings_select on public.app_settings for select to authenticated using (true);
create policy settings_admin on public.app_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Storage bucket for CRM files
insert into storage.buckets (id, name, public)
values ('crm-files', 'crm-files', false)
on conflict (id) do nothing;

create policy crm_files_select on storage.objects for select to authenticated
  using (bucket_id = 'crm-files');
create policy crm_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'crm-files');
create policy crm_files_update on storage.objects for update to authenticated
  using (bucket_id = 'crm-files');
create policy crm_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'crm-files');
