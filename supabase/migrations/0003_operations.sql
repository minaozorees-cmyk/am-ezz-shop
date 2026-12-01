-- =====================================================================
-- المرحلة 1 / ملف 3: المخزون والعمليات
-- =====================================================================

-- المخزون لكل فرع: صف لكل مكوّن أو صنف يُتتبَّع مخزونه
create table public.branch_stock (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  branch_id     uuid not null references public.branches(id) on delete cascade,
  kind          public.stock_kind not null,
  ingredient_id uuid references public.ingredients(id) on delete cascade,
  product_id    uuid references public.products(id) on delete cascade,
  qty           numeric(14,3) not null default 0,     -- قد يكون سالباً (بيع أوفلاين بعد النفاد)
  avg_cost      numeric(14,4) not null default 0,     -- متوسط التكلفة المرجّح (للمالك فقط)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint branch_stock_kind_ok check (
    (kind = 'ingredient' and ingredient_id is not null and product_id is null) or
    (kind = 'product'    and product_id    is not null and ingredient_id is null))
);
create unique index branch_stock_ing_uq  on public.branch_stock(branch_id, ingredient_id) where ingredient_id is not null;
create unique index branch_stock_prod_uq on public.branch_stock(branch_id, product_id)    where product_id is not null;

-- سجل حركات المخزون: يُضاف فقط ولا يُعدَّل
create table public.stock_movements (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  branch_id     uuid not null references public.branches(id) on delete cascade,
  kind          public.stock_kind not null,
  ingredient_id uuid references public.ingredients(id) on delete set null,
  product_id    uuid references public.products(id) on delete set null,
  delta         numeric(14,3) not null,
  reason        public.move_reason not null,
  ref_id        uuid,                       -- فاتورة / مشتريات مرتبطة
  note          text,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index stock_movements_branch_idx on public.stock_movements(branch_id, created_at desc);
create index stock_movements_ref_idx    on public.stock_movements(ref_id) where ref_id is not null;

-- عدّاد أرقام الفواتير لكل فرع
create table public.branch_counters (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  last_no   int not null default 0
);

-- الفواتير. المعرّف يُولَّد على الجهاز (uuid) لضمان عدم التكرار عند المزامنة
create table public.sales (
  id           uuid primary key,
  org_id       uuid not null references public.organizations(id) on delete cascade,
  branch_id    uuid not null references public.branches(id) on delete cascade,
  seq_no       int  not null,
  sold_at      timestamptz not null,
  synced_at    timestamptz not null default now(),
  seller_user_id uuid references auth.users(id) on delete set null,
  seller_name  text not null default '',
  device_id    uuid references public.devices(id) on delete set null,
  payment      public.pay_method not null default 'cash',
  discount     numeric(12,2) not null default 0 check (discount >= 0),
  total        numeric(12,2) not null default 0,
  status       public.sale_status not null default 'active',
  voided_by    uuid references auth.users(id) on delete set null,
  voided_at    timestamptz,
  void_reason  text,
  unique (branch_id, seq_no)
);
create index sales_branch_time_idx on public.sales(branch_id, sold_at desc);
create index sales_seller_idx      on public.sales(seller_user_id, sold_at desc);

-- بنود الفاتورة: السعر والتكلفة وقت البيع مخزَّنان هنا
create table public.sale_items (
  id               uuid primary key default gen_random_uuid(),
  sale_id          uuid not null references public.sales(id) on delete cascade,
  org_id           uuid not null references public.organizations(id) on delete cascade,
  branch_id        uuid not null references public.branches(id) on delete cascade,
  product_id       uuid references public.products(id) on delete set null,
  variant_id       uuid references public.product_variants(id) on delete set null,
  name_snapshot    text not null,
  qty              int not null check (qty > 0),
  price_snapshot   numeric(12,2) not null check (price_snapshot >= 0),
  cost_snapshot    numeric(14,4) not null default 0,    -- للمالك فقط
  price_overridden boolean not null default false       -- السعر المرسل ≠ سعر الكتالوج
);
create index sale_items_sale_idx on public.sale_items(sale_id);

create table public.purchases (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  branch_id     uuid not null references public.branches(id) on delete cascade,
  kind          public.stock_kind not null,
  ingredient_id uuid references public.ingredients(id) on delete set null,
  product_id    uuid references public.products(id) on delete set null,
  name_snapshot text not null,
  qty           numeric(14,3) not null check (qty > 0),
  total_cost    numeric(14,2) not null check (total_cost >= 0),
  supplier      text,
  purchased_at  timestamptz not null default now(),
  created_by    uuid references auth.users(id) on delete set null
);
create index purchases_branch_idx on public.purchases(branch_id, purchased_at desc);

create table public.expenses (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  category   text not null default 'أخرى',
  amount     numeric(14,2) not null check (amount >= 0),
  note       text,
  spent_at   timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index expenses_branch_idx on public.expenses(branch_id, spent_at desc);

-- الورديات (جرد النقدية آخر اليوم) — الواجهة في مرحلة 5
create table public.shifts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  branch_id      uuid not null references public.branches(id) on delete cascade,
  seller_user_id uuid not null references auth.users(id) on delete cascade,
  opened_at      timestamptz not null default now(),
  closed_at      timestamptz,
  opening_cash   numeric(14,2) not null default 0,
  expected_cash  numeric(14,2),
  counted_cash   numeric(14,2),
  note           text,
  updated_at     timestamptz not null default now()
);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,   -- بدون FK عمداً: السجل يبقى حتى لو حُذفت المؤسسة
  actor_id   uuid,
  action     text not null,
  table_name text not null,
  record_id  text,
  before     jsonb,
  after      jsonb,
  at         timestamptz not null default now()
);
create index audit_log_org_idx on public.audit_log(org_id, at desc);

-- نبض يومي لمنع إيقاف المشروع المجاني (يستخدمه workflow الـ keep-alive)
create table public.heartbeat (
  id        bigint generated always as identity primary key,
  pinged_at timestamptz not null default now(),
  source    text
);
