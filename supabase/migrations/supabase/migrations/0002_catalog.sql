-- =====================================================================
-- المرحلة 1 / ملف 2: الكتالوج (على مستوى المؤسسة)
-- =====================================================================

create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  icon       text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name)
);

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  name        text not null check (length(trim(name)) > 0),
  base_price  numeric(12,2) not null default 0 check (base_price >= 0),
  art_key     text,                 -- مفتاح الرسم الافتراضي (SVG) كما في v8
  image_path  text,                 -- مسار الصورة في Supabase Storage (اختياري)
  -- true: يُخصم من مخزون الصنف نفسه (لصنف بلا وصفة). false: متاح دائماً
  track_stock boolean not null default false,
  min_level   numeric(12,3) not null default 8,
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, name)
);
create index products_org_idx on public.products(org_id);
create index products_cat_idx on public.products(category_id);

create table public.product_variants (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),   -- بلدي / فينو / صغير / كبير
  price      numeric(12,2) not null check (price >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, name)
);

-- تكلفة الصنف اليدوية (لصنف بلا وصفة ولا مخزون): للمالك فقط، لا يراها البائع
create table public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  unit_cost  numeric(12,4) not null default 0 check (unit_cost >= 0),
  updated_at timestamptz not null default now()
);

create table public.ingredients (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  unit       text not null default 'وحدة',
  min_level  numeric(12,3) not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name)
);

create table public.recipes (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  product_id    uuid not null references public.products(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  qty_per_unit  numeric(12,4) not null check (qty_per_unit > 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (product_id, ingredient_id)
);
create index recipes_product_idx on public.recipes(product_id);

-- سعر مخصص لفرع معيّن (اختياري). variant_id = null يعني سعر الصنف الأساسي
create table public.branch_prices (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  price      numeric(12,2) not null check (price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint branch_prices_unique unique nulls not distinct (branch_id, product_id, variant_id)
);
