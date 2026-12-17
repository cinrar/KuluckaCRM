-- Onaylı satış düzenlemesi tahsilat tarihini değiştirince kasa hareketi de aynı tarihe gelsin.
-- Denetim satırı satış tutarının yanında taksit planını ve değişen tahsilatları da yazsın.

create or replace function public.update_finance_sale(
  p_sale_id bigint,
  p_lead_id bigint,
  p_sale_date date,
  p_list_amount numeric,
  p_discount_amount numeric,
  p_notes text,
  p_items jsonb default null,
  p_installments jsonb default null,
  p_payments jsonb default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  sale public.finance_sales;
  lead_row public.leads;
  item jsonb;
  inst jsonb;
  pay jsonb;
  inst_row public.finance_installments;
  list_amt numeric;
  disc numeric;
  new_net numeric;
  collected numeric;
  total numeric := 0;
  seq integer := 0;
  inst_id bigint;
  amt numeric;
  due date;
  v_title text;
  keep_ids bigint[] := '{}';
  posted_collected numeric;
  pay_id bigint;
  has_plan boolean := false;
  old_paid timestamptz;
  new_paid timestamptz;
  old_pay_notes text;
  new_pay_notes text;
  payment_changes jsonb := '[]'::jsonb;
  old_installments jsonb := '[]'::jsonb;
  new_installments jsonb := '[]'::jsonb;
begin
  perform set_config('finance.internal', '1', true);
  select * into sale from public.finance_sales where id = p_sale_id for update;
  if sale.id is null then
    raise exception 'Satış bulunamadı.';
  end if;
  rec := public.finance_assert_branch_access(sale.branch_id);

  if sale.status = 'cancelled' then
    raise exception 'İptal satış düzenlenemez.';
  end if;

  select * into lead_row from public.leads where id = p_lead_id and coalesce(is_deleted, false) = false;
  if lead_row.id is null then
    raise exception 'Aday bulunamadı.';
  end if;
  perform public.finance_assert_branch_access(lead_row.branch_id);

  if sale.status = 'confirmed' and lead_row.branch_id is distinct from sale.branch_id then
    raise exception 'Onaylı satışın adayı yalnızca aynı şube içinde değiştirilebilir.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'sequence', i.sequence,
    'title', i.title,
    'due_date', i.due_date,
    'expected_amount', i.expected_amount
  ) order by i.sequence), '[]'::jsonb)
  into old_installments
  from public.finance_installments i
  where i.sale_id = sale.id;

  list_amt := round(coalesce(p_list_amount, 0), 2);
  disc := round(coalesce(p_discount_amount, 0), 2);
  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    list_amt := 0;
    for item in select value from jsonb_array_elements(p_items)
    loop
      list_amt := list_amt + round(coalesce((item->>'quantity')::numeric, 1) * (item->>'unit_price')::numeric, 2);
    end loop;
    list_amt := round(list_amt, 2);
  end if;
  if list_amt < 0 or disc < 0 or disc > list_amt then
    raise exception 'Satış tutarı geçersiz.';
  end if;
  new_net := round(list_amt - disc, 2);
  collected := round(public.finance_sale_collected(sale.id), 2);
  if new_net < collected then
    raise exception 'Net tutar tahsilattan (%) küçük olamaz.', collected;
  end if;

  if sale.status = 'confirmed' then
    if p_installments is not null and jsonb_typeof(p_installments) = 'array' and jsonb_array_length(p_installments) > 0 then
      for inst in select value from jsonb_array_elements(p_installments)
      loop
        inst_id := nullif(inst->>'id', '')::bigint;
        amt := round(nullif(inst->>'expected_amount', '')::numeric, 2);
        if amt is null or amt <= 0 then
          if inst_id is null then
            continue;
          end if;
          raise exception 'Taksit tutarı geçersiz.';
        end if;
        has_plan := true;
        if inst_id is not null then
          select * into inst_row from public.finance_installments where id = inst_id and sale_id = sale.id;
          if inst_row.id is null then
            raise exception 'Taksit bu satısa ait değil.';
          end if;
          posted_collected := round(inst_row.expected_amount - public.finance_installment_remaining(inst_row.id), 2);
          if amt < posted_collected then
            raise exception '"%" taksit tutarı tahsilattan (%) küçük olamaz.', inst_row.title, posted_collected;
          end if;
          keep_ids := array_append(keep_ids, inst_id);
        end if;
        total := total + amt;
      end loop;

      if not has_plan then
        raise exception 'Onaylı satış için ödeme/taksit planı gerekir.';
      end if;
      if round(total, 2) is distinct from new_net then
        raise exception 'Taksit toplamı (%) net satışa (%) eşit olmalıdır.', round(total, 2), new_net;
      end if;
    elsif round(sale.list_amount, 2) is distinct from list_amt
      or round(sale.discount_amount, 2) is distinct from disc then
      raise exception 'Tutar değişikliği için taksit planını da güncelleyin.';
    end if;
  end if;

  update public.finance_sales
  set lead_id = lead_row.id,
      branch_id = case when sale.status = 'draft' then lead_row.branch_id else sale.branch_id end,
      sale_date = coalesce(p_sale_date, sale.sale_date),
      list_amount = list_amt,
      discount_amount = disc,
      discount_percent = case when list_amt > 0 then round(disc / list_amt * 100, 4) else 0 end,
      notes = coalesce(p_notes, ''),
      sold_by = rec.id,
      updated_at = now()
  where id = sale.id;

  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    delete from public.finance_sale_items where sale_id = sale.id;
    for item in select value from jsonb_array_elements(p_items)
    loop
      insert into public.finance_sale_items (
        sale_id, branch_id, service_id, description, quantity, unit_price
      ) values (
        sale.id,
        lead_row.branch_id,
        nullif(item->>'service_id', '')::uuid,
        coalesce(nullif(item->>'description', ''), 'Hizmet'),
        coalesce((item->>'quantity')::numeric, 1),
        (item->>'unit_price')::numeric
      );
    end loop;
  end if;

  if sale.status = 'confirmed' then
    update public.finance_installments
    set lead_id = lead_row.id
    where sale_id = sale.id and lead_id is distinct from lead_row.id;

    update public.finance_payments
    set lead_id = lead_row.id
    where sale_id = sale.id and lead_id is distinct from lead_row.id;

    update public.finance_refunds
    set lead_id = lead_row.id
    where sale_id = sale.id and lead_id is distinct from lead_row.id;

    update public.finance_transactions
    set lead_id = lead_row.id
    where sale_id = sale.id and lead_id is distinct from lead_row.id;

    if has_plan then
      for inst_row in
        select * from public.finance_installments where sale_id = sale.id
      loop
        if not (inst_row.id = any(keep_ids)) then
          if exists (
            select 1 from public.finance_payment_allocations a where a.installment_id = inst_row.id
          ) then
            raise exception 'Tahsilat kaydı olan taksit silinemez: %', inst_row.title;
          end if;
          delete from public.finance_installments where id = inst_row.id;
        end if;
      end loop;

      update public.finance_installments
      set sequence = sequence + 100000
      where sale_id = sale.id;

      seq := 0;
      for inst in select value from jsonb_array_elements(p_installments)
      loop
        inst_id := nullif(inst->>'id', '')::bigint;
        amt := round(nullif(inst->>'expected_amount', '')::numeric, 2);
        if amt is null or amt <= 0 then
          continue;
        end if;
        seq := seq + 1;
        due := nullif(inst->>'due_date', '')::date;
        v_title := coalesce(nullif(btrim(inst->>'title'), ''), seq || '. Taksit');
        if inst_id is not null then
          update public.finance_installments
          set sequence = seq,
              title = v_title,
              due_date = due,
              expected_amount = amt,
              lead_id = lead_row.id
          where id = inst_id;
        else
          insert into public.finance_installments (
            sale_id, branch_id, lead_id, sequence, title, due_date, expected_amount, currency
          ) values (
            sale.id, sale.branch_id, lead_row.id, seq, v_title, due, amt, sale.currency
          );
        end if;
      end loop;
    end if;

    if p_payments is not null and jsonb_typeof(p_payments) = 'array' then
      for pay in select value from jsonb_array_elements(p_payments)
      loop
        pay_id := nullif(pay->>'id', '')::bigint;
        if pay_id is null then
          continue;
        end if;

        select p.paid_at, p.notes
        into old_paid, old_pay_notes
        from public.finance_payments p
        where p.id = pay_id
          and p.sale_id = sale.id
          and p.status = 'posted';
        if not found then
          raise exception 'Tahsilat bu satısa ait değil veya iptal edilmiş.';
        end if;

        update public.finance_payments
        set paid_at = coalesce(nullif(pay->>'paid_at', '')::timestamptz, paid_at),
            notes = coalesce(pay->>'notes', finance_payments.notes)
        where id = pay_id
          and sale_id = sale.id
          and status = 'posted'
        returning paid_at, notes into new_paid, new_pay_notes;

        if old_paid is distinct from new_paid then
          if exists (
            select 1
            from public.finance_transactions t
            join public.finance_accounts a on a.id = t.account_id
            where t.payment_id = pay_id
              and t.entry_type = 'payment_in'
              and not public.finance_tx_counts_toward_balance(new_paid, a.opening_balance_at)
          ) then
            raise exception 'Tahsilat tarihi, kasa açılış tarihinden önce olamaz.';
          end if;

          update public.finance_transactions
          set occurred_at = new_paid
          where payment_id = pay_id
            and entry_type = 'payment_in';
        end if;

        if old_paid is distinct from new_paid or old_pay_notes is distinct from new_pay_notes then
          payment_changes := payment_changes || jsonb_build_array(jsonb_build_object(
            'id', pay_id,
            'old_paid_at', old_paid,
            'new_paid_at', new_paid,
            'old_notes', old_pay_notes,
            'new_notes', new_pay_notes
          ));
        end if;
      end loop;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id,
      'sequence', i.sequence,
      'title', i.title,
      'due_date', i.due_date,
      'expected_amount', i.expected_amount
    ) order by i.sequence), '[]'::jsonb)
    into new_installments
    from public.finance_installments i
    where i.sale_id = sale.id;
  end if;

  perform public.finance_write_audit(
    sale.branch_id,
    case when sale.status = 'draft' then 'sale.update_draft' else 'sale.update' end,
    'finance_sales',
    sale.id::text,
    jsonb_build_object(
      'list_amount', sale.list_amount,
      'discount_amount', sale.discount_amount,
      'lead_id', sale.lead_id,
      'sale_date', sale.sale_date,
      'notes', sale.notes,
      'installments', old_installments
    ),
    jsonb_build_object(
      'list_amount', list_amt,
      'discount_amount', disc,
      'lead_id', lead_row.id,
      'sale_date', coalesce(p_sale_date, sale.sale_date),
      'notes', coalesce(p_notes, ''),
      'installments', case when sale.status = 'confirmed' then new_installments else old_installments end,
      'payments', payment_changes
    )
  );
  return sale.id;
end;
$$;

grant execute on function public.update_finance_sale(bigint, bigint, date, numeric, numeric, text, jsonb, jsonb, jsonb) to authenticated;
revoke all on function public.update_finance_sale(bigint, bigint, date, numeric, numeric, text, jsonb, jsonb, jsonb) from public, anon;
