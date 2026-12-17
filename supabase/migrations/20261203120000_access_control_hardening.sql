-- Access control hardening:
-- 1) Prevent profile self-escalation (role / branch_id / is_active)
-- 2) Stop trusting auth signup metadata for role/branch
-- 3) Isolate crm-files storage by branch path prefix

-- ---------------------------------------------------------------------------
-- Signup: never take role/branch from client-controlled user metadata
-- ---------------------------------------------------------------------------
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
    'teacher',
    null,
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

comment on function public.handle_new_user() is
  'Creates a default teacher profile on auth signup. Privileged role/branch assignment must happen via admin/service-role paths only.';

-- ---------------------------------------------------------------------------
-- Profiles: column-level privilege guard + tighter update policies
-- ---------------------------------------------------------------------------
create or replace function public.enforce_profile_privilege_guards()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  caller public.profiles;
begin
  -- Service-role / migration / trigger contexts without a JWT may manage profiles.
  if auth.uid() is null then
    return new;
  end if;

  select * into caller
  from public.profiles
  where id = auth.uid()
  limit 1;

  if caller is null or caller.is_active is not true then
    raise exception 'Profil güncelleme yetkisi yok';
  end if;

  if caller.role = 'admin' then
    return new;
  end if;

  -- Non-admins cannot change role or branch.
  if new.role is distinct from old.role
     or new.branch_id is distinct from old.branch_id then
    raise exception 'Rol veya şube yalnızca merkez yönetici tarafından değiştirilebilir';
  end if;

  -- Branch managers may toggle is_active for teachers in their own branch.
  if new.is_active is distinct from old.is_active then
    if caller.role = 'branch_manager'
       and caller.branch_id is not null
       and old.role = 'teacher'
       and old.branch_id = caller.branch_id
       and new.role = 'teacher'
       and new.branch_id is not distinct from old.branch_id then
      return new;
    end if;
    raise exception 'Aktiflik durumu için yetkiniz yok';
  end if;

  -- Self may update non-privileged fields on own row.
  if new.id = auth.uid() then
    return new;
  end if;

  -- Branch managers may update teacher profile fields within their branch.
  if caller.role = 'branch_manager'
     and caller.branch_id is not null
     and old.role = 'teacher'
     and old.branch_id = caller.branch_id
     and new.role = 'teacher'
     and new.branch_id = caller.branch_id then
    return new;
  end if;

  raise exception 'Profil güncelleme yetkisi yok';
end;
$$;

drop trigger if exists trg_profiles_privilege_guards on public.profiles;
create trigger trg_profiles_privilege_guards
  before update on public.profiles
  for each row
  execute function public.enforce_profile_privilege_guards();

drop policy if exists profiles_update_self on public.profiles;

create policy profiles_update_admin on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy profiles_update_self_nonpriv on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy profiles_update_branch_manager on public.profiles
  for update to authenticated
  using (
    role = 'teacher'
    and branch_id is not null
    and branch_id = public.user_branch_id()
    and exists (
      select 1
      from public.profiles me
      where me.id = auth.uid()
        and me.is_active = true
        and me.role = 'branch_manager'
        and me.branch_id = public.profiles.branch_id
    )
  )
  with check (
    role = 'teacher'
    and branch_id is not null
    and branch_id = public.user_branch_id()
    and exists (
      select 1
      from public.profiles me
      where me.id = auth.uid()
        and me.is_active = true
        and me.role = 'branch_manager'
        and me.branch_id = public.profiles.branch_id
    )
  );

-- ---------------------------------------------------------------------------
-- Storage: crm-files objects are branch-scoped by first path segment
-- Expected object keys: {branch_uuid}/documents|notes/...
-- ---------------------------------------------------------------------------
create or replace function public.storage_object_branch_id(object_name text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  folder text;
begin
  folder := split_part(object_name, '/', 1);
  if folder is null or folder = '' then
    return null;
  end if;
  begin
    return folder::uuid;
  exception
    when invalid_text_representation then
      return null;
  end;
end;
$$;

create or replace function public.can_access_crm_file(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or public.can_access_branch(public.storage_object_branch_id(object_name));
$$;

drop policy if exists crm_files_select on storage.objects;
drop policy if exists crm_files_insert on storage.objects;
drop policy if exists crm_files_update on storage.objects;
drop policy if exists crm_files_delete on storage.objects;

create policy crm_files_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'crm-files'
    and public.can_access_crm_file(name)
  );

create policy crm_files_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'crm-files'
    and public.can_access_crm_file(name)
  );

create policy crm_files_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'crm-files'
    and public.can_access_crm_file(name)
  )
  with check (
    bucket_id = 'crm-files'
    and public.can_access_crm_file(name)
  );

create policy crm_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'crm-files'
    and public.can_access_crm_file(name)
  );

grant execute on function public.storage_object_branch_id(text) to authenticated;
grant execute on function public.can_access_crm_file(text) to authenticated;
