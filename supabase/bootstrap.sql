-- =====================================================================
-- التهيئة الأولية (تُشغَّل مرة واحدة من Supabase → SQL Editor)
-- قبل التشغيل: أنشئ المستخدمين من Authentication → Users → Add user
-- (مع تفعيل Auto Confirm User):
--   1) vensantneva@gmail.com   (المالك)
--   2) minaozorees@gmail.com   (مدير المنصة)
-- آمن للتكرار: لا يعمل لو المؤسسة موجودة.
-- =====================================================================
do $$
declare
  v_owner  uuid;
  v_admin  uuid;
  v_org    uuid;
  v_branch uuid;
  v_n      int;
begin
  select id into v_owner from auth.users where email = 'vensantneva@gmail.com';
  select id into v_admin from auth.users where email = 'minaozorees@gmail.com';
  if v_owner is null or v_admin is null then
    raise exception 'أنشئ المستخدمين أولاً من Authentication → Users (المالك ومدير المنصة)';
  end if;
  if exists (select 1 from public.organizations) then
    raise notice 'تمت التهيئة سابقاً — لا تغيير';
    return;
  end if;

  insert into public.organizations(name) values ('عم عز') returning id into v_org;
  insert into public.branches(org_id, name) values (v_org, 'الفرع الرئيسي') returning id into v_branch;

  insert into public.profiles(id, org_id, full_name) values
    (v_owner, v_org, 'المالك'),
    (v_admin, null,  'مدير المنصة');

  insert into public.memberships(user_id, org_id, branch_id, role, display_name)
  values (v_owner, v_org, null, 'owner', 'المالك');

  insert into public.platform_admins(user_id) values (v_admin);

  v_n := public.seed_menu(v_org);
  raise notice 'تمت التهيئة: مؤسسة + فرع + % صنف', v_n;
end $$;

