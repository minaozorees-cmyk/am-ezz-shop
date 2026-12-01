-- =====================================================================
-- المرحلة 1 / ملف 4: دوال المنطق (RPC)
-- كل الكتابة الحساسة تتم هنا داخل transaction واحدة
-- أخطاء الصلاحية = SQLSTATE 42501 ، أخطاء البيانات = 22023
-- =====================================================================

-- ---------------------------------------------------------------------
-- دوال داخلية (لا تُمنح لأي دور من التطبيق)
-- ---------------------------------------------------------------------
create function public.next_seq(p_branch uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.branch_counters(branch_id, last_no) values (p_branch, 1)
  on conflict (branch_id) do update set last_no = public.branch_counters.last_no + 1
  returning last_no into v;
  return v;
end $$;

create function public.log_audit(p_org uuid, p_action text, p_table text,
                                 p_record text, p_before jsonb, p_after jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(org_id, actor_id, action, table_name, record_id, before, after)
  values (p_org, auth.uid(), p_action, p_table, p_record, p_before, p_after);
end $$;

-- تغيير المخزون + تسجيل الحركة. p_item = معرّف المكوّن أو الصنف حسب p_kind
create function public.apply_stock(
  p_org uuid, p_branch uuid, p_kind public.stock_kind, p_item uuid, p_delta numeric,
  p_reason public.move_reason, p_ref uuid, p_note text, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'ingredient' then
    insert into public.branch_stock(org_id, branch_id, kind, ingredient_id, qty)
    values (p_org, p_branch, 'ingredient', p_item, p_delta)
    on conflict (branch_id, ingredient_id) where ingredient_id is not null
    do update set qty = public.branch_stock.qty + excluded.qty, updated_at = now();

    insert into public.stock_movements(org_id, branch_id, kind, ingredient_id, delta, reason, ref_id, note, created_by)
    values (p_org, p_branch, 'ingredient', p_item, p_delta, p_reason, p_ref, p_note, p_user);
  else
    insert into public.branch_stock(org_id, branch_id, kind, product_id, qty)
    values (p_org, p_branch, 'product', p_item, p_delta)
    on conflict (branch_id, product_id) where product_id is not null
    do update set qty = public.branch_stock.qty + excluded.qty, updated_at = now();

    insert into public.stock_movements(org_id, branch_id, kind, product_id, delta, reason, ref_id, note, created_by)
    values (p_org, p_branch, 'product', p_item, p_delta, p_reason, p_ref, p_note, p_user);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- checkout: تسجيل فاتورة + خصم المخزون في transaction واحدة (idempotent)
-- الحمولة:
-- { "id": uuid, "branch_id": uuid, "sold_at": iso, "payment": "cash|card|wallet",
--   "discount": 0, "device_id": uuid?,
--   "items": [ {"product_id": uuid, "variant_id": uuid?, "qty": 2, "price": 20?} ] }
-- ---------------------------------------------------------------------
create function public.checkout(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid     uuid := auth.uid();
  v_id      uuid := nullif(p->>'id', '')::uuid;
  v_branch  uuid := nullif(p->>'branch_id', '')::uuid;
  v_org     uuid;
  v_dev     uuid := nullif(p->>'device_id', '')::uuid;
  v_exist   public.sales%rowtype;
  v_seq     int;
  v_sold    timestamptz;
  v_pay     public.pay_method;
  v_disc    numeric(12,2);
  v_sub     numeric(14,2) := 0;
  v_name    text;
  v_item    jsonb;
  v_prod    public.products%rowtype;
  v_qty     int;
  v_var_id  uuid;
  v_var_nm  text;
  v_var_pr  numeric;
  v_catalog numeric;
  v_price   numeric;
  v_cost    numeric;
  v_has_rcp boolean;
  r         record;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if v_id is null or v_branch is null then
    raise exception 'invalid payload' using errcode = '22023';
  end if;

  -- قفل على معرّف الفاتورة: يمنع التكرار عند إرسال نفس الطلب مرتين بالتوازي
  perform pg_advisory_xact_lock(hashtextextended(v_id::text, 0));

  select * into v_exist from public.sales where id = v_id;
  if found then
    if not public.can_access_branch(v_exist.branch_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return jsonb_build_object('id', v_exist.id, 'seq_no', v_exist.seq_no,
                              'total', v_exist.total, 'duplicate', true);
  end if;

  select b.org_id into v_org from public.branches b where b.id = v_branch and b.is_active;
  if v_org is null then
    raise exception 'branch not found or inactive' using errcode = '22023';
  end if;
  if not public.can_access_branch(v_branch) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_dev is not null and not exists (
       select 1 from public.devices d
       where d.id = v_dev and d.branch_id = v_branch and not d.is_revoked) then
    raise exception 'device revoked or unknown' using errcode = '42501';
  end if;

  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'empty cart' using errcode = '22023';
  end if;

  v_sold := least(coalesce(nullif(p->>'sold_at', '')::timestamptz, now()), now());
  v_pay  := coalesce(nullif(p->>'payment', ''), 'cash')::public.pay_method;
  v_disc := greatest(0, coalesce(nullif(p->>'discount', '')::numeric, 0));

  select coalesce(nullif(m.display_name, ''), '') into v_name
  from public.memberships m
  where m.user_id = v_uid and m.org_id = v_org and m.is_active
  order by (m.role = 'owner') desc limit 1;

  v_seq := public.next_seq(v_branch);

  insert into public.sales(id, org_id, branch_id, seq_no, sold_at, seller_user_id,
                           seller_name, device_id, payment, discount, total)
  values (v_id, v_org, v_branch, v_seq, v_sold, v_uid, coalesce(v_name, ''), v_dev, v_pay, 0, 0);

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty <= 0 then
      raise exception 'invalid qty' using errcode = '22023';
    end if;

    select * into v_prod from public.products
    where id = (v_item->>'product_id')::uuid and org_id = v_org and is_active;
    if not found then
      raise exception 'unknown product' using errcode = '22023';
    end if;

    v_var_id := nullif(v_item->>'variant_id', '')::uuid;
    v_var_nm := null; v_var_pr := null;
    if v_var_id is not null then
      select pv.name, pv.price into v_var_nm, v_var_pr
      from public.product_variants pv
      where pv.id = v_var_id and pv.product_id = v_prod.id;
      if not found then
        raise exception 'unknown variant' using errcode = '22023';
      end if;
    end if;

    -- سعر الكتالوج: سعر الفرع ← سعر النوع ← السعر الأساسي
    select bp.price into v_catalog from public.branch_prices bp
    where bp.branch_id = v_branch and bp.product_id = v_prod.id
      and bp.variant_id is not distinct from v_var_id;
    v_catalog := coalesce(v_catalog, v_var_pr, v_prod.base_price);

    -- السعر المُرسل من الجهاز هو سعر لحظة البيع (مهم للأوفلاين). الفرق يُعلَّم للمالك
    v_price := coalesce(nullif(v_item->>'price', '')::numeric, v_catalog);
    if v_price < 0 then
      raise exception 'invalid price' using errcode = '22023';
    end if;

    v_has_rcp := exists (select 1 from public.recipes rc where rc.product_id = v_prod.id);

    -- التكلفة وقت البيع
    if v_has_rcp then
      select coalesce(sum(rc.qty_per_unit * coalesce(bs.avg_cost, 0)), 0) into v_cost
      from public.recipes rc
      left join public.branch_stock bs
        on bs.branch_id = v_branch and bs.ingredient_id = rc.ingredient_id
      where rc.product_id = v_prod.id;
    else
      select nullif(bs.avg_cost, 0) into v_cost from public.branch_stock bs
      where bs.branch_id = v_branch and bs.product_id = v_prod.id;
      if v_cost is null then
        select pc.unit_cost into v_cost from public.product_costs pc where pc.product_id = v_prod.id;
      end if;
      v_cost := coalesce(v_cost, 0);
    end if;

    insert into public.sale_items(sale_id, org_id, branch_id, product_id, variant_id,
                                  name_snapshot, qty, price_snapshot, cost_snapshot, price_overridden)
    values (v_id, v_org, v_branch, v_prod.id, v_var_id,
            v_prod.name || coalesce(' (' || v_var_nm || ')', ''),
            v_qty, v_price, v_cost, v_price <> v_catalog);

    -- خصم المخزون
    if v_has_rcp then
      for r in select rc.ingredient_id, rc.qty_per_unit from public.recipes rc
               where rc.product_id = v_prod.id loop
        perform public.apply_stock(v_org, v_branch, 'ingredient', r.ingredient_id,
                                   -(r.qty_per_unit * v_qty), 'sale', v_id, null, v_uid);
      end loop;
    elsif v_prod.track_stock then
      perform public.apply_stock(v_org, v_branch, 'product', v_prod.id,
                                 -v_qty, 'sale', v_id, null, v_uid);
    end if;

    v_sub := v_sub + v_price * v_qty;
  end loop;

  v_disc := least(v_disc, v_sub);
  update public.sales set discount = v_disc, total = v_sub - v_disc where id = v_id;

  return jsonb_build_object('id', v_id, 'seq_no', v_seq, 'total', v_sub - v_disc, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------------
-- void_sale: إلغاء فاتورة وإرجاع المخزون من حركاتها الأصلية بالضبط
-- ---------------------------------------------------------------------
create function public.void_sale(p_sale uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  s public.sales%rowtype;
  m record;
begin
  select * into s from public.sales where id = p_sale for update;
  if not found then
    raise exception 'sale not found' using errcode = '22023';
  end if;
  if not public.can_manage_branch(s.branch_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if s.status = 'void' then
    return;
  end if;

  update public.sales
     set status = 'void', voided_by = auth.uid(), voided_at = now(), void_reason = p_reason
   where id = p_sale;

  for m in
    select sm.kind, sm.ingredient_id, sm.product_id, sum(sm.delta) as d
    from public.stock_movements sm
    where sm.reason = 'sale' and sm.ref_id = p_sale
    group by sm.kind, sm.ingredient_id, sm.product_id
  loop
    perform public.apply_stock(s.org_id, s.branch_id, m.kind,
                               coalesce(m.ingredient_id, m.product_id), -m.d,
                               'void', p_sale, p_reason, auth.uid());
  end loop;

  perform public.log_audit(s.org_id, 'VOID', 'sales', p_sale::text,
                           jsonb_build_object('status', 'active', 'total', s.total),
                           jsonb_build_object('status', 'void', 'reason', p_reason));
end $$;

-- ---------------------------------------------------------------------
-- add_purchase: توريد مكوّن/صنف مع متوسط تكلفة مرجّح (مثل v8)
-- { "id": uuid?, "branch_id": uuid, "kind": "ingredient|product", "item_id": uuid,
--   "qty": 10, "total_cost": 100, "supplier": "..", "purchased_at": iso? }
-- ---------------------------------------------------------------------
create function public.add_purchase(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_branch  uuid := nullif(p->>'branch_id', '')::uuid;
  v_org     uuid;
  v_kind    public.stock_kind := (p->>'kind')::public.stock_kind;
  v_item    uuid := nullif(p->>'item_id', '')::uuid;
  v_qty     numeric := (p->>'qty')::numeric;
  v_total   numeric := (p->>'total_cost')::numeric;
  v_id      uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_name    text;
  v_old_qty numeric := 0;
  v_old_avg numeric := 0;
  v_base    numeric;
  v_new_avg numeric;
begin
  select b.org_id into v_org from public.branches b where b.id = v_branch;
  if v_org is null then
    raise exception 'branch not found' using errcode = '22023';
  end if;
  if not public.can_manage_branch(v_branch) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_kind is null or v_item is null or v_qty is null or v_qty <= 0
     or v_total is null or v_total < 0 then
    raise exception 'invalid purchase' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_branch::text || v_item::text, 0));

  if exists (select 1 from public.purchases where id = v_id) then
    return v_id;     -- إعادة إرسال نفس العملية
  end if;

  if v_kind = 'ingredient' then
    select i.name into v_name from public.ingredients i where i.id = v_item and i.org_id = v_org;
    select bs.qty, bs.avg_cost into v_old_qty, v_old_avg
    from public.branch_stock bs where bs.branch_id = v_branch and bs.ingredient_id = v_item;
  else
    select pr.name into v_name from public.products pr where pr.id = v_item and pr.org_id = v_org;
    select bs.qty, bs.avg_cost into v_old_qty, v_old_avg
    from public.branch_stock bs where bs.branch_id = v_branch and bs.product_id = v_item;
  end if;
  if v_name is null then
    raise exception 'unknown item' using errcode = '22023';
  end if;

  v_base    := greatest(coalesce(v_old_qty, 0), 0);
  v_new_avg := round((v_base * coalesce(v_old_avg, 0) + v_total) / (v_base + v_qty), 4);

  perform public.apply_stock(v_org, v_branch, v_kind, v_item, v_qty, 'purchase', v_id,
                             p->>'supplier', auth.uid());

  if v_kind = 'ingredient' then
    update public.branch_stock set avg_cost = v_new_avg
     where branch_id = v_branch and ingredient_id = v_item;
  else
    update public.branch_stock set avg_cost = v_new_avg
     where branch_id = v_branch and product_id = v_item;
  end if;

  insert into public.purchases(id, org_id, branch_id, kind, ingredient_id, product_id,
                               name_snapshot, qty, total_cost, supplier, purchased_at, created_by)
  values (v_id, v_org, v_branch, v_kind,
          case when v_kind = 'ingredient' then v_item end,
          case when v_kind = 'product' then v_item end,
          v_name, v_qty, v_total, p->>'supplier',
          coalesce(nullif(p->>'purchased_at', '')::timestamptz, now()), auth.uid());

  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- adjust_stock: ضبط الكمية (جرد) — يسجّل الفرق كحركة «adjust» + سجل تدقيق
-- ---------------------------------------------------------------------
create function public.adjust_stock(p_branch uuid, p_kind public.stock_kind, p_item uuid,
                                    p_new_qty numeric, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_cur numeric := 0;
begin
  select b.org_id into v_org from public.branches b where b.id = p_branch;
  if v_org is null then
    raise exception 'branch not found' using errcode = '22023';
  end if;
  if not public.can_manage_branch(p_branch) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_new_qty is null then
    raise exception 'invalid qty' using errcode = '22023';
  end if;

  if p_kind = 'ingredient' then
    select bs.qty into v_cur from public.branch_stock bs
    where bs.branch_id = p_branch and bs.ingredient_id = p_item;
  else
    select bs.qty into v_cur from public.branch_stock bs
    where bs.branch_id = p_branch and bs.product_id = p_item;
  end if;
  v_cur := coalesce(v_cur, 0);

  if p_new_qty = v_cur then
    return;
  end if;

  perform public.apply_stock(v_org, p_branch, p_kind, p_item, p_new_qty - v_cur,
                             'adjust', null, p_note, auth.uid());
  perform public.log_audit(v_org, 'ADJUST_STOCK', 'branch_stock', p_item::text,
                           jsonb_build_object('qty', v_cur),
                           jsonb_build_object('qty', p_new_qty, 'note', p_note));
end $$;

-- ---------------------------------------------------------------------
-- create_branch: إنشاء فرع جديد (المالك فقط). يُنسخ سعر الفرع من فرع آخر اختيارياً
-- المخزون يبدأ بصفر. الكتالوج مشترك على مستوى المؤسسة
-- ---------------------------------------------------------------------
create function public.create_branch(p_org uuid, p_name text, p_address text default null,
                                     p_copy_from uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_new uuid;
begin
  if not public.is_owner(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_copy_from is not null and public.branch_org(p_copy_from) is distinct from p_org then
    raise exception 'source branch not in organization' using errcode = '22023';
  end if;

  insert into public.branches(org_id, name, address)
  values (p_org, trim(p_name), p_address)
  returning id into v_new;

  if p_copy_from is not null then
    insert into public.branch_prices(org_id, branch_id, product_id, variant_id, price)
    select bp.org_id, v_new, bp.product_id, bp.variant_id, bp.price
    from public.branch_prices bp where bp.branch_id = p_copy_from;
  end if;

  perform public.log_audit(p_org, 'CREATE_BRANCH', 'branches', v_new::text, null,
                           jsonb_build_object('name', p_name, 'copied_from', p_copy_from));
  return v_new;
end $$;

-- ---------------------------------------------------------------------
-- PIN: للمدير/البائع. التنفيذ من Edge Function فقط (service_role)
-- ---------------------------------------------------------------------
create function public.set_member_pin(p_membership uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  m public.memberships%rowtype;
  o record;
begin
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'pin must be 4-8 digits' using errcode = '22023';
  end if;
  select * into m from public.memberships where id = p_membership;
  if not found or m.role = 'owner' then
    raise exception 'invalid membership' using errcode = '22023';
  end if;

  -- منع تكرار نفس الـ PIN داخل الفرع (حتى يمكن الدخول بالـ PIN وحده)
  for o in
    select ms.id, ms.pin_hash from public.memberships ms
    where ms.branch_id = m.branch_id and ms.id <> m.id and ms.is_active
      and ms.role in ('seller', 'manager') and ms.pin_hash is not null
  loop
    if crypt(p_pin, o.pin_hash) = o.pin_hash then
      raise exception 'pin already used in this branch' using errcode = '23505';
    end if;
  end loop;

  update public.memberships
     set pin_hash = crypt(p_pin, gen_salt('bf', 10))
   where id = p_membership;
end $$;

-- التحقق من PIN على جهاز مسجّل. يُرجع دائماً صفاً واحداً (لا يرمي خطأ حتى تُحفظ محاولات الفشل)
create function public.verify_member_pin(p_device uuid, p_pin text)
returns table(status text, membership_id uuid, user_id uuid, branch_id uuid, display_name text)
language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  d public.devices%rowtype;
  a public.pin_attempts%rowtype;
  m record;
begin
  select * into d from public.devices dv where dv.id = p_device and not dv.is_revoked;
  if not found then
    return query select 'device_revoked'::text, null::uuid, null::uuid, null::uuid, null::text;
    return;
  end if;

  insert into public.pin_attempts(device_id) values (p_device) on conflict (device_id) do nothing;
  select * into a from public.pin_attempts pa where pa.device_id = p_device for update;

  if a.locked_until is not null and a.locked_until > now() then
    return query select 'locked'::text, null::uuid, null::uuid, null::uuid, null::text;
    return;
  end if;

  for m in
    select ms.id as mid, ms.user_id as uid, ms.pin_hash as ph, ms.display_name as dn
    from public.memberships ms
    where ms.branch_id = d.branch_id and ms.role in ('seller', 'manager')
      and ms.is_active and ms.pin_hash is not null
  loop
    if crypt(p_pin, m.ph) = m.ph then
      update public.pin_attempts set fail_count = 0, locked_until = null, updated_at = now()
       where device_id = p_device;
      update public.devices set last_seen = now() where id = p_device;
      return query select 'ok'::text, m.mid, m.uid, d.branch_id, m.dn;
      return;
    end if;
  end loop;

  update public.pin_attempts
     set fail_count = fail_count + 1,
         locked_until = case when fail_count + 1 >= 5 then now() + interval '5 minutes' end,
         updated_at = now()
   where device_id = p_device;
  return query select 'invalid'::text, null::uuid, null::uuid, null::uuid, null::text;
end $$;

-- ---------------------------------------------------------------------
-- keep-alive: نبض خفيف يستدعيه GitHub Action يومياً
-- ---------------------------------------------------------------------
create function public.ping() returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  select max(pinged_at) into t from public.heartbeat;
  if t is null or t < now() - interval '1 minute' then
    insert into public.heartbeat(source) values ('keepalive');
    delete from public.heartbeat where pinged_at < now() - interval '30 days';
    t := now();
  end if;
  return t;
end $$;

-- ---------------------------------------------------------------------
-- جلسات الدعم الفني (مدير المنصة)
-- ---------------------------------------------------------------------
create function public.start_support_session(p_org uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organizations o
                 where o.id = p_org and o.support_access
                   and (o.support_until is null or o.support_until > now())) then
    raise exception 'owner has not enabled support access' using errcode = '42501';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'reason required' using errcode = '22023';
  end if;

  -- أغلق أي جلسة مفتوحة سابقة لنفس المؤسسة
  update public.support_sessions set ended_at = now()
   where admin_id = auth.uid() and org_id = p_org and ended_at is null;

  insert into public.support_sessions(admin_id, org_id, reason)
  values (auth.uid(), p_org, trim(p_reason)) returning id into v;

  perform public.log_audit(p_org, 'SUPPORT_START', 'support_sessions', v::text, null,
                           jsonb_build_object('reason', trim(p_reason)));
  return v;
end $$;

create function public.end_support_session(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  update public.support_sessions set ended_at = now()
   where id = p_session and admin_id = auth.uid() and ended_at is null
  returning org_id into v_org;
  if v_org is not null then
    perform public.log_audit(v_org, 'SUPPORT_END', 'support_sessions', p_session::text, null, null);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- report_summary: أرقام الداشبورد لفرع أو عدة فروع (المالك/المدير أو دعم فني مفعّل)
-- ---------------------------------------------------------------------
create function public.report_summary(p_branches uuid[], p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b uuid;
  v_count   int;
  v_gross   numeric;
  v_disc    numeric;
  v_net     numeric;
  v_cogs    numeric;
  v_exp     numeric;
  v_buy     numeric;
  v_pay     jsonb;
  v_by_br   jsonb;
begin
  if p_branches is null or array_length(p_branches, 1) is null then
    raise exception 'no branches' using errcode = '22023';
  end if;
  foreach b in array p_branches loop
    if not public.can_view_finance(b) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end loop;

  select count(*), coalesce(sum(s.total + s.discount), 0), coalesce(sum(s.discount), 0), coalesce(sum(s.total), 0)
    into v_count, v_gross, v_disc, v_net
  from public.sales s
  where s.branch_id = any(p_branches) and s.status = 'active'
    and s.sold_at >= p_from and s.sold_at < p_to;

  select coalesce(sum(si.cost_snapshot * si.qty), 0) into v_cogs
  from public.sale_items si join public.sales s on s.id = si.sale_id
  where s.branch_id = any(p_branches) and s.status = 'active'
    and s.sold_at >= p_from and s.sold_at < p_to;

  select coalesce(sum(e.amount), 0) into v_exp from public.expenses e
  where e.branch_id = any(p_branches) and e.spent_at >= p_from and e.spent_at < p_to;

  select coalesce(sum(pu.total_cost), 0) into v_buy from public.purchases pu
  where pu.branch_id = any(p_branches) and pu.purchased_at >= p_from and pu.purchased_at < p_to;

  select coalesce(jsonb_object_agg(x.pay, x.t), '{}'::jsonb) into v_pay
  from (select s.payment::text as pay, sum(s.total) as t from public.sales s
        where s.branch_id = any(p_branches) and s.status = 'active'
          and s.sold_at >= p_from and s.sold_at < p_to
        group by s.payment) x;

  select coalesce(jsonb_agg(jsonb_build_object(
           'branch_id', x.bid, 'net', x.net, 'cogs', x.cogs, 'expenses', x.exp)), '[]'::jsonb)
    into v_by_br
  from (
    select u.bid,
      coalesce((select sum(s.total) from public.sales s
                where s.branch_id = u.bid and s.status = 'active'
                  and s.sold_at >= p_from and s.sold_at < p_to), 0) as net,
      coalesce((select sum(si.cost_snapshot * si.qty)
                from public.sale_items si join public.sales s on s.id = si.sale_id
                where s.branch_id = u.bid and s.status = 'active'
                  and s.sold_at >= p_from and s.sold_at < p_to), 0) as cogs,
      coalesce((select sum(e.amount) from public.expenses e
                where e.branch_id = u.bid and e.spent_at >= p_from and e.spent_at < p_to), 0) as exp
    from unnest(p_branches) as u(bid)) x;

  return jsonb_build_object(
    'sales_count',  v_count,
    'gross',        v_gross,
    'discount',     v_disc,
    'net',          v_net,
    'cogs',         v_cogs,
    'gross_profit', v_net - v_cogs,
    'expenses',     v_exp,
    'purchases',    v_buy,
    'net_profit',   v_net - v_cogs - v_exp,
    'by_payment',   v_pay,
    'by_branch',    v_by_br);
end $$;
