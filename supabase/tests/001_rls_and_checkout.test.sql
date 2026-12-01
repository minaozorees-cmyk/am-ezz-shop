-- اختبارات pgTAP للمرحلة 1:  supabase test db
-- تغطي: الصلاحيات (بائع/مالك/مدير منصة)، checkout، منع التكرار، خصم المخزون، الإلغاء
begin;
select plan(14);

-- دالة مساعدة: التحدث باسم مستخدم معيّن (مثل طلب حقيقي من التطبيق)
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  execute 'set local role authenticated';
end $$;

-- ===== بيانات الاختبار (بصلاحية postgres) =====
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'seller1@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 'seller2@test.local'),
  ('00000000-0000-0000-0000-0000000000a4', 'admin@test.local');

insert into public.organizations(id, name) values ('00000000-0000-0000-0000-0000000000b0', 'Test Org');
insert into public.branches(id, org_id, name) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b0', 'B1'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b0', 'B2');

insert into public.memberships(user_id, org_id, branch_id, role, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b0', null, 'owner',  'Owner'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000b1', 'seller', 'S1'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000b2', 'seller', 'S2');
insert into public.platform_admins(user_id) values ('00000000-0000-0000-0000-0000000000a4');

insert into public.products(id, org_id, name, base_price) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b0', 'Sausage', 20);
insert into public.ingredients(id, org_id, name, unit) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b0', 'Meat', 'kg');
insert into public.recipes(org_id, product_id, ingredient_id, qty_per_unit) values
  ('00000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 0.5);

-- ===== المالك يورّد 10 كجم بتكلفة 100 (متوسط 10 للكيلو) =====
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$
  select public.add_purchase('{"branch_id":"00000000-0000-0000-0000-0000000000b1","kind":"ingredient",
    "item_id":"00000000-0000-0000-0000-0000000000d1","qty":10,"total_cost":100}'::jsonb)
$$, 'owner can add a purchase');

-- ===== البائع 1 يبيع 2 × 20 =====
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select is(
  (public.checkout('{"id":"00000000-0000-0000-0000-0000000000e1","branch_id":"00000000-0000-0000-0000-0000000000b1",
    "payment":"cash","items":[{"product_id":"00000000-0000-0000-0000-0000000000c1","qty":2}]}'::jsonb)->>'seq_no')::int,
  1, 'checkout returns seq 1');

select is(
  (public.checkout('{"id":"00000000-0000-0000-0000-0000000000e1","branch_id":"00000000-0000-0000-0000-0000000000b1",
    "payment":"cash","items":[{"product_id":"00000000-0000-0000-0000-0000000000c1","qty":2}]}'::jsonb)->>'duplicate')::boolean,
  true, 'same sale id is idempotent (no duplicate)');

-- المخزون والتكلفة (بصلاحية postgres)
reset role;
select is((select qty from public.branch_stock
           where branch_id = '00000000-0000-0000-0000-0000000000b1'
             and ingredient_id = '00000000-0000-0000-0000-0000000000d1'),
          9::numeric, 'stock deducted once per recipe (10 - 2*0.5 = 9)');
select is((select cost_snapshot from public.sale_items limit 1),
          5::numeric, 'cost snapshot = 0.5 kg * 10 = 5');

-- ===== حدود البائع =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$select cost_snapshot from public.sale_items$$, '42501', null,
  'seller cannot read cost_snapshot');
select is((select count(*) from public.sales)::int, 1, 'seller sees own sale today');

reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select throws_ok($$
  select public.checkout('{"id":"00000000-0000-0000-0000-0000000000e2","branch_id":"00000000-0000-0000-0000-0000000000b1",
    "items":[{"product_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]}'::jsonb)
$$, '42501', null, 'seller of another branch cannot sell in B1');
select is((select count(*) from public.sales)::int, 0, 'other seller sees no sales');
select throws_ok($$
  select public.add_purchase('{"branch_id":"00000000-0000-0000-0000-0000000000b2","kind":"ingredient",
    "item_id":"00000000-0000-0000-0000-0000000000d1","qty":1,"total_cost":1}'::jsonb)
$$, '42501', null, 'seller cannot add purchases');

-- ===== المالك يلغي الفاتورة فيرجع المخزون =====
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.void_sale('00000000-0000-0000-0000-0000000000e1', 'test')$$,
  'owner can void a sale');
reset role;
select is((select qty from public.branch_stock
           where branch_id = '00000000-0000-0000-0000-0000000000b1'
             and ingredient_id = '00000000-0000-0000-0000-0000000000d1'),
          10::numeric, 'void restores stock exactly');

-- ===== مدير المنصة: لا يرى المبيعات إلا بإذن المالك + جلسة مسجّلة =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select is((select count(*) from public.sales)::int, 0, 'platform admin cannot see sales by default');

reset role;
update public.organizations set support_access = true where id = '00000000-0000-0000-0000-0000000000b0';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select public.start_support_session('00000000-0000-0000-0000-0000000000b0', 'support test');
select is((select count(*) from public.sales)::int, 1,
          'platform admin sees sales only with owner permission and an open support session');

select * from finish();
rollback;
