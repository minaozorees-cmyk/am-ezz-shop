-- =====================================================================
-- عم عز — المرحلة 5: الورديات + جرد النقدية
-- شغّله كاملاً مرة واحدة في Supabase SQL Editor. آمن لإعادة التشغيل.
-- يتطلب أن تكون الدوال التالية موجودة من مراحل سابقة:
--   can_access_branch(uuid), can_manage_branch(uuid), support_ok(uuid), log_audit(...)
-- =====================================================================

-- ---------- 1) الجدول ----------
create table if not exists public.shifts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  branch_id      uuid not null references public.branches(id) on delete cascade,
  seller_user_id uuid not null references auth.users(id) on delete cascade,
  opened_at      timestamptz not null default now(),
  closed_at      timestamptz,
  opening_cash   numeric not null default 0,
  expected_cash  numeric,
  counted_cash   numeric,
  note           text,
  updated_at     timestamptz not null default now()
);

create index if not exists shifts_branch_opened_idx on public.shifts (branch_id, opened_at);
create index if not exists shifts_seller_idx        on public.shifts (seller_user_id, opened_at desc);

-- وردية واحدة مفتوحة فقط لكل بائع في نفس الوقت (دفاع إضافي بجانب تحقق الدالة)
create unique index if not exists shifts_one_open_per_seller
  on public.shifts (seller_user_id) where closed_at is null;

alter table public.shifts enable row level security;
revoke all on public.shifts from public, anon, authenticated;
-- القراءة فقط مباحة مباشرة للعميل. الكتابة (فتح/إغلاق) حصراً عبر الدوال
-- SECURITY DEFINER أدناه، التي تتحقق من الصلاحية وتطبّق قواعد العمل بنفسها
-- وتنفّذ كمالك الدالة (تتجاوز RLS) — لا داعي لمنح insert/update لـ authenticated،
-- ومنحهما كان يسمح بتعديل counted_cash/expected_cash مباشرة عبر REST متجاوزاً close_shift.
grant select on public.shifts to authenticated;

-- ---------- 2) RLS ----------
drop policy if exists shifts_insert on public.shifts;
drop policy if exists shifts_update on public.shifts;

drop policy if exists shifts_select on public.shifts;
create policy shifts_select on public.shifts
  for select using (
    seller_user_id = auth.uid()
    or public.can_manage_branch(branch_id)
    or public.support_ok(org_id)
  );

-- ---------- 3) فتح وردية ----------
-- يمنع فتح أكثر من وردية مفتوحة لنفس البائع، ويشتق org_id من الفرع (لا يُؤخذ من العميل)
create or replace function public.open_shift(
  p_branch uuid,
  p_opening_cash numeric default 0,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_id uuid;
  s public.shifts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'invalid opening_cash' using errcode = '22023';
  end if;
  if not public.can_access_branch(p_branch) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.shifts where seller_user_id = auth.uid() and closed_at is null) then
    raise exception 'shift already open' using errcode = '22023';
  end if;

  insert into public.shifts (org_id, branch_id, seller_user_id, opening_cash, note)
  select b.org_id, p_branch, auth.uid(), p_opening_cash, nullif(p_note, '')
  from public.branches b
  where b.id = p_branch and b.is_active
  returning id into v_id;

  if v_id is null then
    raise exception 'branch not found or inactive' using errcode = '22023';
  end if;

  select * into s from public.shifts where id = v_id;

  perform public.log_audit(
    s.org_id, 'OPEN_SHIFT', 'shifts', s.id::text,
    null,
    jsonb_build_object('branch_id', s.branch_id, 'opening_cash', s.opening_cash)
  );

  return to_jsonb(s);
end $$;

revoke all on function public.open_shift(uuid, numeric, text) from public, anon;
grant execute on function public.open_shift(uuid, numeric, text) to authenticated;

-- ---------- 4) إغلاق وردية ----------
-- expected_cash = opening_cash + مجموع المبيعات النقدية النشطة خلال فترة الوردية
create or replace function public.close_shift(
  p_shift uuid,
  p_counted_cash numeric,
  p_note text default null
) returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  s public.shifts%rowtype;
  v_expected numeric;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'invalid counted_cash' using errcode = '22023';
  end if;

  select * into s from public.shifts where id = p_shift for update;
  if not found then
    raise exception 'shift not found' using errcode = '22023';
  end if;
  if s.closed_at is not null then
    raise exception 'shift already closed' using errcode = '22023';
  end if;

  -- الملكية: صاحب الوردية OR can_manage_branch
  if s.seller_user_id <> auth.uid() and not public.can_manage_branch(s.branch_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- expected_cash = opening_cash + SUM(total) للمبيعات النقدية النشطة خلال الوردية
  select coalesce(sum(x.total), 0) into v_expected
  from public.sales x
  where x.branch_id = s.branch_id
    and x.seller_user_id = s.seller_user_id
    and x.payment = 'cash'
    and x.status = 'active'
    and x.sold_at >= s.opened_at
    and x.sold_at <= now();
  v_expected := coalesce(s.opening_cash, 0) + v_expected;

  update public.shifts
    set closed_at = now(),
        expected_cash = v_expected,
        counted_cash = p_counted_cash,
        note = coalesce(p_note, note),
        updated_at = now()
  where id = p_shift;

  perform public.log_audit(
    s.org_id,
    'CLOSE_SHIFT',
    'shifts',
    p_shift::text,
    jsonb_build_object('expected', v_expected, 'counted', p_counted_cash, 'diff', p_counted_cash - v_expected),
    null
  );
end $$;

revoke all on function public.close_shift(uuid, numeric, text) from public, anon;
grant execute on function public.close_shift(uuid, numeric, text) to authenticated;

-- ---------- 5) تقرير الوردية (مبيعات، عدد فواتير، طرق الدفع، الفرق) ----------
-- يعمل للوردية المفتوحة (حساب حيّ حتى الآن) وللمُغلقة (نفس الحساب حتى closed_at)
create or replace function public.shift_report(p_shift uuid)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  s public.shifts%rowtype;
  v_sales_count integer;
  v_gross numeric;
  v_discount numeric;
  v_net numeric;
  v_cash numeric;
  v_by_payment jsonb;
  v_expected numeric;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into s from public.shifts where id = p_shift;
  if not found then
    raise exception 'shift not found' using errcode = '22023';
  end if;
  if s.seller_user_id <> auth.uid() and not public.can_manage_branch(s.branch_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select
    count(*), coalesce(sum(total + discount), 0), coalesce(sum(discount), 0), coalesce(sum(total), 0),
    coalesce(sum(total) filter (where payment = 'cash'), 0)
  into v_sales_count, v_gross, v_discount, v_net, v_cash
  from public.sales
  where branch_id = s.branch_id
    and seller_user_id = s.seller_user_id
    and status = 'active'
    and sold_at >= s.opened_at
    and sold_at <= coalesce(s.closed_at, now());

  select coalesce(jsonb_object_agg(payment, jsonb_build_object('amount', amt, 'count', cnt)), '{}'::jsonb)
  into v_by_payment
  from (
    select payment, sum(total) as amt, count(*) as cnt
    from public.sales
    where branch_id = s.branch_id
      and seller_user_id = s.seller_user_id
      and status = 'active'
      and sold_at >= s.opened_at
      and sold_at <= coalesce(s.closed_at, now())
    group by payment
  ) g;

  v_expected := coalesce(s.opening_cash, 0) + v_cash;

  return jsonb_build_object(
    'shift_id', s.id,
    'branch_id', s.branch_id,
    'opened_at', s.opened_at,
    'closed_at', s.closed_at,
    'opening_cash', coalesce(s.opening_cash, 0),
    'counted_cash', s.counted_cash,
    'sales_count', v_sales_count,
    'gross', v_gross,
    'discount', v_discount,
    'net', v_net,
    'by_payment', v_by_payment,
    'expected_cash', v_expected,
    'diff', case when s.closed_at is not null
                 then coalesce(s.counted_cash, 0) - coalesce(s.expected_cash, v_expected)
                 else null end
  );
end $$;

revoke all on function public.shift_report(uuid) from public, anon;
grant execute on function public.shift_report(uuid) to authenticated;

-- ---------- 6) قائمة ورديات الفرع للمالك/المدير (لصفحة «الورديات») ----------
create or replace function public.list_shifts(
  p_branches uuid[],
  p_from timestamptz,
  p_to timestamptz
) returns setof public.shifts
language sql stable security definer set search_path to 'public'
as $$
  select s.*
  from public.shifts s
  where s.branch_id = any(p_branches)
    and s.opened_at >= p_from and s.opened_at < p_to
    and (public.can_manage_branch(s.branch_id) or public.support_ok(s.org_id))
  order by s.opened_at desc
  limit 500;
$$;

revoke all on function public.list_shifts(uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.list_shifts(uuid[], timestamptz, timestamptz) to authenticated;
