-- =====================================================================
-- المرحلة 1 / ملف 1: النواة
-- مؤسسات، فروع، أعضاء/أدوار، أجهزة، مدير المنصة، جلسات الدعم الفني
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

create type public.app_role    as enum ('owner', 'manager', 'seller');
create type public.pay_method  as enum ('cash', 'card', 'wallet');
create type public.sale_status as enum ('active', 'void');
create type public.stock_kind  as enum ('ingredient', 'product');
create type public.move_reason as enum
  ('sale', 'void', 'purchase', 'adjust', 'transfer_in', 'transfer_out', 'initial');

create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- المؤسسة والفروع
-- ---------------------------------------------------------------------
create table public.organizations (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) > 0),
  -- «السماح بالدعم الفني»: يشغّله المالك فقط، وله مهلة اختيارية
  support_access boolean not null default false,
  support_until  timestamptz,
  settings       jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.branches (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  address    text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name)
);
create index branches_org_idx on public.branches(org_id);

-- ---------------------------------------------------------------------
-- المستخدمون والعضويات
-- ---------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  org_id     uuid references public.organizations(id) on delete set null,
  full_name  text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  org_id       uuid not null references public.organizations(id) on delete cascade,
  branch_id    uuid references public.branches(id) on delete cascade,
  role         public.app_role not null,
  display_name text not null default '',
  pin_hash     text,                       -- bcrypt، لا يُقرأ من التطبيق أبداً
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- المالك على مستوى المؤسسة، أما المدير والبائع فلا بد من فرع
  constraint memberships_branch_required check (role = 'owner' or branch_id is not null),
  constraint memberships_unique unique nulls not distinct (user_id, org_id, branch_id)
);
create index memberships_user_idx on public.memberships(user_id) where is_active;
create index memberships_org_idx  on public.memberships(org_id);

-- ---------------------------------------------------------------------
-- الأجهزة وأكواد الربط ومحاولات الـ PIN
-- ---------------------------------------------------------------------
create table public.devices (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  name       text not null default '',
  registered_by uuid references auth.users(id) on delete set null,
  last_seen  timestamptz,
  is_revoked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index devices_branch_idx on public.devices(branch_id);

create table public.device_link_codes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  code_hash  text not null,
  created_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  used_at    timestamptz,
  device_id  uuid references public.devices(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.pin_attempts (
  device_id    uuid primary key references public.devices(id) on delete cascade,
  fail_count   int not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- مدير المنصة وجلسات الدعم الفني
-- ---------------------------------------------------------------------
create table public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.support_sessions (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid not null references auth.users(id) on delete cascade,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  reason     text not null default '',
  started_at timestamptz not null default now(),
  ended_at   timestamptz
);
create index support_sessions_open_idx on public.support_sessions(admin_id, org_id) where ended_at is null;

-- ---------------------------------------------------------------------
-- دوال الصلاحيات المساعدة
-- security definer حتى لا تدخل سياسات RLS في حلقة (recursion)
-- ---------------------------------------------------------------------
create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create function public.branch_org(p_branch uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.branches where id = p_branch;
$$;

create function public.is_owner(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = auth.uid() and m.org_id = p_org
      and m.role = 'owner' and m.is_active);
$$;

create function public.can_access_org(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = auth.uid() and m.org_id = p_org and m.is_active);
$$;

-- أي عضو نشط له وصول للفرع: المالك (كل الفروع) أو مدير/بائع مربوط بالفرع
create function public.can_access_branch(p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.branches b
    join public.memberships m on m.org_id = b.org_id
    where b.id = p_branch
      and m.user_id = auth.uid() and m.is_active
      and (m.role = 'owner' or m.branch_id = p_branch));
$$;

-- إدارة الفرع: المالك أو مدير الفرع
create function public.can_manage_branch(p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.branches b
    join public.memberships m on m.org_id = b.org_id
    where b.id = p_branch
      and m.user_id = auth.uid() and m.is_active
      and (m.role = 'owner' or (m.role = 'manager' and m.branch_id = p_branch)));
$$;

-- وصول مدير المنصة لبيانات المبيعات: لا يتحقق إلا بثلاثة شروط معاً
-- 1) هو مدير منصة  2) المالك فعّل الدعم الفني (ولم تنتهِ مهلته)
-- 3) لديه جلسة دعم مفتوحة (آخر 4 ساعات) مسجّلة في support_sessions
create function public.support_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
    and exists (
      select 1 from public.organizations o
      where o.id = p_org and o.support_access
        and (o.support_until is null or o.support_until > now()))
    and exists (
      select 1 from public.support_sessions s
      where s.admin_id = auth.uid() and s.org_id = p_org
        and s.ended_at is null and s.started_at > now() - interval '4 hours');
$$;

create function public.can_view_finance(p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_manage_branch(p_branch)
      or public.support_ok(public.branch_org(p_branch));
$$;

-- بداية «اليوم» بتوقيت القاهرة (لحصر ما يراه البائع في فواتير اليوم)
create function public.shop_today_start() returns timestamptz
language sql stable as $$
  select date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo';
$$;
