-- Bind tasks to profile ids for reliable "my work" matching

alter table public.tasks
  add column if not exists owner_id uuid references public.profiles (id) on delete set null;

create index if not exists idx_tasks_owner_id on public.tasks (owner_id);

update public.tasks as t
set owner_id = p.id
from public.profiles as p
where t.owner_id is null
  and lower(trim(t.owner)) = lower(trim(p.display_name));
