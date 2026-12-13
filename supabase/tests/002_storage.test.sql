-- اختبارات صور الأصناف: المالك يرفع في مجلد مؤسسته فقط، والبائع لا يرفع
begin;
select plan(4);

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'seller@test.local');
insert into public.organizations(id, name) values
  ('00000000-0000-0000-0000-0000000000b0', 'Org A'),
  ('00000000-0000-0000-0000-0000000000b9', 'Org B');
insert into public.branches(id, org_id, name) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b0', 'B1');
insert into public.memberships(user_id, org_id, branch_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b0', null, 'owner'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000b1', 'seller');

select is((select public from storage.buckets where id = 'product-images'), true, 'bucket exists and is public-read');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$insert into storage.objects(bucket_id, name)
  values ('product-images', '00000000-0000-0000-0000-0000000000b0/p1.webp')$$,
  'owner can upload into own org folder');
select throws_ok($$insert into storage.objects(bucket_id, name)
  values ('product-images', '00000000-0000-0000-0000-0000000000b9/p1.webp')$$,
  '42501', null, 'owner cannot upload into another org folder');

reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$insert into storage.objects(bucket_id, name)
  values ('product-images', '00000000-0000-0000-0000-0000000000b0/p2.webp')$$,
  '42501', null, 'seller cannot upload');

select * from finish();
rollback;
