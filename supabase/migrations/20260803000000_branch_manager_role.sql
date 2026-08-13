-- Add branch_manager role and tighten branch-scoped management policies

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'branch_manager', 'teacher'));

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

create or replace function public.is_branch_manager()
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
      and role = 'branch_manager'
      and is_active = true
      and branch_id is not null
  );
$$;

create or replace function public.can_manage_branch_users(target_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or (
      public.is_branch_manager()
      and target_branch is not null
      and target_branch = public.user_branch_id()
    );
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

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (
    id = auth.uid()
    or public.is_admin()
    or public.can_manage_branch_users(branch_id)
  )
  with check (
    id = auth.uid()
    or public.is_admin()
    or public.can_manage_branch_users(branch_id)
  );

drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using (public.is_admin() or public.can_access_branch(branch_id));
