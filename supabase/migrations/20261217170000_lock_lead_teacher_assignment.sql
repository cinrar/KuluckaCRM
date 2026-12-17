-- Öğretmen, şubesindeki başka bir adayı kendine yazarak finansını açamasın.
-- Yeni aday açarken sorumlu yalnızca kendisi olabilir.
-- Mevcut adayda sorumlu ve şube değişimini yönetici yapar.

create or replace function public.enforce_lead_assignment_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid;
  caller_role text;
begin
  select id, role
    into caller_id, caller_role
  from public.profiles
  where id = auth.uid()
    and is_active = true;

  if caller_role is distinct from 'teacher' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.assigned_teacher_id := caller_id;
    return new;
  end if;

  if new.assigned_teacher_id is distinct from old.assigned_teacher_id
     or new.branch_id is distinct from old.branch_id then
    raise exception 'Öğretmen sorumlu öğretmeni veya şubeyi değiştiremez.';
  end if;

  return new;
end;
$$;

drop trigger if exists leads_assignment_guard on public.leads;
create trigger leads_assignment_guard
  before insert or update on public.leads
  for each row execute function public.enforce_lead_assignment_guard();

drop policy if exists lead_teachers_all on public.lead_teachers;
drop policy if exists lead_teachers_select on public.lead_teachers;
drop policy if exists lead_teachers_manager_write on public.lead_teachers;
drop policy if exists lead_teachers_self_insert on public.lead_teachers;
drop policy if exists lead_teachers_self_delete on public.lead_teachers;

create policy lead_teachers_select on public.lead_teachers
  for select to authenticated
  using (
    exists (
      select 1
      from public.leads as lead
      where lead.id = lead_id
        and public.can_access_branch(lead.branch_id)
    )
  );

create policy lead_teachers_manager_write on public.lead_teachers
  for all to authenticated
  using (
    exists (
      select 1
      from public.leads as lead
      where lead.id = lead_id
        and public.can_manage_branch_users(lead.branch_id)
    )
  )
  with check (
    exists (
      select 1
      from public.leads as lead
      join public.profiles as teacher on teacher.id = teacher_id
      where lead.id = lead_id
        and public.can_manage_branch_users(lead.branch_id)
        and teacher.role = 'teacher'
        and teacher.is_active = true
        and teacher.branch_id is not distinct from lead.branch_id
    )
  );

create policy lead_teachers_self_insert on public.lead_teachers
  for insert to authenticated
  with check (
    teacher_id = auth.uid()
    and exists (
      select 1
      from public.leads as lead
      join public.profiles as me on me.id = auth.uid()
      where lead.id = lead_id
        and me.is_active = true
        and me.role = 'teacher'
        and lead.assigned_teacher_id = auth.uid()
        and lead.branch_id is not distinct from me.branch_id
    )
  );

create policy lead_teachers_self_delete on public.lead_teachers
  for delete to authenticated
  using (
    teacher_id = auth.uid()
    and exists (
      select 1
      from public.leads as lead
      where lead.id = lead_id
        and lead.assigned_teacher_id = auth.uid()
    )
  );
