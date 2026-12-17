-- Pasif hesap şube verisine giremesin.
-- Taksit bakiyesinde tahsilat, kalan ile aynı net tanımı kullansın (iade düşülmüş).
-- İkinci sorumlu öğretmen de kendi adayının finansını görebilsin.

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
    and is_active = true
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

create or replace function public.finance_teacher_can_read_lead(p_lead_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.leads l
    join public.profiles p
      on p.id = auth.uid()
     and p.is_active = true
     and p.role = 'teacher'
    where l.id = p_lead_id
      and l.branch_id is not distinct from p.branch_id
      and (
        l.assigned_teacher_id = p.id
        or exists (
          select 1
          from public.lead_teachers lt
          where lt.lead_id = l.id
            and lt.teacher_id = p.id
        )
      )
  );
$$;

create or replace view public.finance_installment_balances
with (security_invoker = true) as
select
  i.id,
  i.sale_id,
  i.branch_id,
  i.lead_id,
  i.sequence,
  i.title,
  i.due_date,
  i.expected_amount,
  i.currency,
  i.legacy_installment_id,
  i.expected_amount - public.finance_installment_remaining(i.id) as collected_amount,
  public.finance_installment_remaining(i.id) as remaining_amount,
  case
    when public.finance_installment_remaining(i.id) <= 0 then 'paid'
    when i.due_date is not null
      and i.due_date < current_date
      and public.finance_installment_remaining(i.id) > 0 then 'overdue'
    when public.finance_installment_remaining(i.id) < i.expected_amount then 'partial'
    else 'pending'
  end as status
from public.finance_installments i
join public.finance_sales s on s.id = i.sale_id
where not s.is_deleted;
