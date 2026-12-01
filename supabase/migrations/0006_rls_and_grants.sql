-- =====================================================================
-- المرحلة 1 / ملف 6: الأمان — RLS + الصلاحيات على مستوى الجدول والعمود
-- القاعدة: ممنوع افتراضياً. الكتابة الحساسة عبر دوال RPC فقط.
-- =====================================================================

-- 1) تفعيل RLS على كل الجداول
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2) السياسات
-- ---------------------------------------------------------------------
-- المؤسسة
create policy org_select on public.organizations for select to authenticated
  using (public.can_access_org(id) or public.is_platform_admin());
create policy org_update on public.organizations for update to authenticated
  using (public.is_owner(id)) with check (public.is_owner(id));

-- الفروع
create policy branches_select on public.branches for select to authenticated
  using (public.can_access_branch(id) or public.is_platform_admin());
create policy branches_update on public.branches for update to authenticated
  using (public.is_owner(org_id)) with check (public.is_owner(org_id));

-- الملفات الشخصية
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_owner(org_id) or public.is_platform_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- العضويات (pin_hash محجوب بصلاحية الأعمدة أدناه)
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_owner(org_id) or public.is_platform_admin());

-- الأجهزة
create policy devices_select on public.devices for select to authenticated
  using (public.can_manage_branch(branch_id) or public.is_platform_admin());
create policy devices_update on public.devices for update to authenticated
  using (public.can_manage_branch(branch_id)) with check (public.can_manage_branch(branch_id));

-- مدير المنصة وجلسات الدعم
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = auth.uid());
create policy support_sessions_select on public.support_sessions for select to authenticated
  using (admin_id = auth.uid() or public.is_owner(org_id));

-- الكتالوج: قراءة لكل أعضاء المؤسسة، والكتابة للمالك
do $$
declare t text;
begin
  foreach t in array array['categories','products','product_variants','ingredients','recipes','branch_prices']
  loop
    execute format($f$create policy %1$s_select on public.%1$I for select to authenticated
                      using (public.can_access_org(org_id) or public.is_platform_admin())$f$, t);
    execute format($f$create policy %1$s_insert on public.%1$I for insert to authenticated
                      with check (public.is_owner(org_id))$f$, t);
    execute format($f$create policy %1$s_update on public.%1$I for update to authenticated
                      using (public.is_owner(org_id)) with check (public.is_owner(org_id))$f$, t);
    execute format($f$create policy %1$s_delete on public.%1$I for delete to authenticated
                      using (public.is_owner(org_id))$f$, t);
  end loop;
end $$;

-- تكلفة الصنف اليدوية: للمالك (أو دعم فني مفعّل) فقط
create policy product_costs_select on public.product_costs for select to authenticated
  using (public.is_owner(org_id) or public.support_ok(org_id));
create policy product_costs_insert on public.product_costs for insert to authenticated
  with check (public.is_owner(org_id));
create policy product_costs_update on public.product_costs for update to authenticated
  using (public.is_owner(org_id)) with check (public.is_owner(org_id));
create policy product_costs_delete on public.product_costs for delete to authenticated
  using (public.is_owner(org_id));

-- المخزون وحركاته: للمالك/المدير (فيها متوسط التكلفة). البائع يرى الكميات من View
create policy branch_stock_select on public.branch_stock for select to authenticated
  using (public.can_manage_branch(branch_id) or public.support_ok(org_id));
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (public.can_manage_branch(branch_id) or public.support_ok(org_id));

-- الفواتير: المالك/المدير كل الفرع، البائع فواتيره اليوم فقط، الدعم الفني بإذن وجلسة
create policy sales_select on public.sales for select to authenticated
  using (
    public.can_manage_branch(branch_id)
    or public.support_ok(org_id)
    or (seller_user_id = auth.uid() and sold_at >= public.shop_today_start())
  );
-- البنود تتبع صلاحية الفاتورة (سياسة sales تُطبَّق على المستعلم الداخلي)
create policy sale_items_select on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_items.sale_id));

create policy purchases_select on public.purchases for select to authenticated
  using (public.can_manage_branch(branch_id) or public.support_ok(org_id));

create policy expenses_select on public.expenses for select to authenticated
  using (public.can_manage_branch(branch_id) or public.support_ok(org_id));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (public.can_manage_branch(branch_id) and created_by = auth.uid());
create policy expenses_update on public.expenses for update to authenticated
  using (public.is_owner(org_id)) with check (public.is_owner(org_id));
create policy expenses_delete on public.expenses for delete to authenticated
  using (public.is_owner(org_id));

create policy shifts_select on public.shifts for select to authenticated
  using (seller_user_id = auth.uid() or public.can_manage_branch(branch_id) or public.support_ok(org_id));
create policy shifts_insert on public.shifts for insert to authenticated
  with check (seller_user_id = auth.uid() and public.can_access_branch(branch_id));
create policy shifts_update on public.shifts for update to authenticated
  using (seller_user_id = auth.uid() or public.can_manage_branch(branch_id))
  with check (seller_user_id = auth.uid() or public.can_manage_branch(branch_id));

create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_owner(org_id) or public.support_ok(org_id));

-- heartbeat / pin_attempts / device_link_codes / branch_counters:
-- RLS مفعّل بدون أي سياسة = مغلقة تماماً أمام التطبيق (تُستخدم من الدوال والـ Edge Functions فقط)

-- ---------------------------------------------------------------------
-- 3) Views للبائع / للمالك
-- ملاحظة: الـ Views تعمل بصلاحيات منشئها (عمداً) وتفلتر بدوال الصلاحيات نفسها
-- ---------------------------------------------------------------------
-- كميات المخزون بدون متوسط التكلفة (يستخدمها البائع لمعرفة المتاح)
create view public.v_branch_stock as
  select bs.id, bs.org_id, bs.branch_id, bs.kind, bs.ingredient_id, bs.product_id, bs.qty
  from public.branch_stock bs
  where public.can_access_branch(bs.branch_id);

-- بنود الفواتير كاملة (بالتكلفة) للمالك/المدير أو الدعم الفني المفعّل
create view public.v_sale_items_full as
  select si.*
  from public.sale_items si
  where public.can_view_finance(si.branch_id);

-- ---------------------------------------------------------------------
-- 4) الصلاحيات على الجداول (دفاع إضافي فوق RLS)
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;

grant select on
  public.organizations, public.branches, public.profiles, public.devices,
  public.platform_admins, public.support_sessions,
  public.categories, public.products, public.product_variants, public.ingredients,
  public.recipes, public.branch_prices, public.product_costs,
  public.branch_stock, public.stock_movements, public.sales,
  public.purchases, public.expenses, public.shifts, public.audit_log
  to authenticated;

-- أعمدة محدّدة فقط: بدون pin_hash وبدون cost_snapshot / price_overridden
grant select (id, user_id, org_id, branch_id, role, display_name, is_active, created_at)
  on public.memberships to authenticated;
grant select (id, sale_id, org_id, branch_id, product_id, variant_id, name_snapshot, qty, price_snapshot)
  on public.sale_items to authenticated;

grant select on public.v_branch_stock, public.v_sale_items_full to authenticated;

-- الكتابة المباشرة المسموحة (والباقي عبر RPC)
grant update (name, settings, support_access, support_until) on public.organizations to authenticated;
grant update (name, address, is_active)                      on public.branches      to authenticated;
grant update (full_name)                                     on public.profiles      to authenticated;
grant update (name, is_revoked)                              on public.devices       to authenticated;
grant insert, update, delete on
  public.categories, public.products, public.product_variants, public.ingredients,
  public.recipes, public.branch_prices, public.product_costs to authenticated;
grant insert, update, delete on public.expenses to authenticated;
grant insert, update on public.shifts to authenticated;

-- ---------------------------------------------------------------------
-- 5) صلاحيات تنفيذ الدوال: نسحب الكل ثم نمنح بالتحديد
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;

-- دوال الصلاحيات تُستدعى داخل سياسات RLS بصلاحية المستخدم، فلازم يملك تنفيذها
grant execute on function
  public.is_platform_admin(), public.branch_org(uuid), public.is_owner(uuid),
  public.can_access_org(uuid), public.can_access_branch(uuid),
  public.can_manage_branch(uuid), public.support_ok(uuid),
  public.can_view_finance(uuid), public.shop_today_start()
  to authenticated;

-- RPC للتطبيق
grant execute on function
  public.checkout(jsonb),
  public.void_sale(uuid, text),
  public.add_purchase(jsonb),
  public.adjust_stock(uuid, public.stock_kind, uuid, numeric, text),
  public.create_branch(uuid, text, text, uuid),
  public.report_summary(uuid[], timestamptz, timestamptz),
  public.start_support_session(uuid, text),
  public.end_support_session(uuid)
  to authenticated;

-- keep-alive يُستدعى بمفتاح anon من GitHub Action
grant execute on function public.ping() to anon, authenticated;

-- PIN: من Edge Functions فقط (service_role)
grant execute on function
  public.set_member_pin(uuid, text), public.verify_member_pin(uuid, text)
  to service_role;

-- ---------------------------------------------------------------------
-- 6) أي كائن جديد في migrations لاحقة يبدأ مغلقاً، ويُمنح صراحةً
-- ---------------------------------------------------------------------
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;
