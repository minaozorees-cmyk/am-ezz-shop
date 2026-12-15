-- =====================================================================
-- عم عز — المرحلة 6: التقارير المفصلة
-- شغّله كاملاً مرة واحدة في Supabase SQL Editor. آمن لإعادة التشغيل.
-- يتطلب من المراحل السابقة: support_ok(uuid) + الجداول
--   sales, sale_items, expenses, purchases, branch_stock, stock_movements,
--   products, categories, ingredients, branches, memberships.
--
-- كل الدوال: SECURITY DEFINER + STABLE، تُرجع jsonb واحداً (فلا ينطبق عليها
-- حدّ الـ 1000 صف في PostgREST)، وتقتصر على المالك (أو support_ok) فقط.
-- الفواتير الملغاة (status='void') لا تدخل في أي مبلغ؛ تُعدّ فقط في report_sales.
-- COGS = sum(qty * cost_snapshot) أي تكلفة لحظة البيع.
-- =====================================================================

-- ---------- 0) مساعد داخلي: الفروع المسموح للمستخدم بتقاريرها ----------
-- المالك النشط في المؤسسة، أو support_ok(org). غير ذلك → مصفوفة فارغة.
create or replace function public._rpt_branches(p_branches uuid[])
returns uuid[]
language sql stable security definer set search_path to 'public'
as $$
  select coalesce(array_agg(b.id), '{}'::uuid[])
  from public.branches b
  where b.id = any(p_branches)
    and auth.uid() is not null
    and (
      exists (
        select 1 from public.memberships m
        where m.user_id = auth.uid() and m.org_id = b.org_id
          and m.role = 'owner' and m.is_active
      )
      or public.support_ok(b.org_id)
    );
$$;
revoke all on function public._rpt_branches(uuid[]) from public, anon, authenticated;

-- ---------- 1) قائمة الدخل لفترة واحدة (داخلي) ----------
create or replace function public._rpt_income(p_b uuid[], p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_cnt integer; v_gross numeric; v_disc numeric; v_net numeric; v_cogs numeric;
  v_exp numeric; v_pur numeric; v_exp_cat jsonb;
begin
  select count(*), coalesce(sum(total + discount), 0), coalesce(sum(discount), 0), coalesce(sum(total), 0)
    into v_cnt, v_gross, v_disc, v_net
  from public.sales
  where branch_id = any(p_b) and status = 'active' and sold_at >= p_from and sold_at < p_to;

  select coalesce(sum(i.qty * coalesce(i.cost_snapshot, 0)), 0) into v_cogs
  from public.sale_items i
  join public.sales s on s.id = i.sale_id
  where s.branch_id = any(p_b) and s.status = 'active' and s.sold_at >= p_from and s.sold_at < p_to;

  select coalesce(sum(amount), 0) into v_exp
  from public.expenses
  where branch_id = any(p_b) and spent_at >= p_from and spent_at < p_to;

  select coalesce(jsonb_agg(jsonb_build_object('category', category, 'amount', amt) order by amt desc), '[]'::jsonb)
    into v_exp_cat
  from (
    select coalesce(nullif(category, ''), 'بدون تصنيف') as category, sum(amount) as amt
    from public.expenses
    where branch_id = any(p_b) and spent_at >= p_from and spent_at < p_to
    group by 1
  ) g;

  select coalesce(sum(total_cost), 0) into v_pur
  from public.purchases
  where branch_id = any(p_b) and purchased_at >= p_from and purchased_at < p_to;

  return jsonb_build_object(
    'sales_count', v_cnt,
    'gross', v_gross,
    'discount', v_disc,
    'net', v_net,
    'cogs', v_cogs,
    'gross_profit', v_net - v_cogs,
    'expenses', v_exp,
    'purchases', v_pur,
    'net_profit', v_net - v_cogs - v_exp,
    'expenses_by_category', v_exp_cat
  );
end $$;
revoke all on function public._rpt_income(uuid[], timestamptz, timestamptz) from public, anon, authenticated;

-- ---------- 2) تقرير المبيعات: KPIs + يومي + طرق الدفع ----------
create or replace function public.report_sales(
  p_branches uuid[],
  p_from timestamptz,
  p_to timestamptz,
  p_seller uuid default null,
  p_payment text default null,
  p_tz text default 'Africa/Cairo'
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_b uuid[];
  d0 date; d1 date;
  v_kpis jsonb; v_daily jsonb; v_pay jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_b := public._rpt_branches(p_branches);
  if coalesce(array_length(v_b, 1), 0) = 0 then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  d0 := (p_from at time zone p_tz)::date;
  d1 := ((p_to - interval '1 millisecond') at time zone p_tz)::date;
  if d1 < d0 then d1 := d0; end if;
  if d1 - d0 > 400 then d0 := d1 - 400; end if;

  with r as (
    select x.id, x.status::text as status, x.payment::text as payment, x.total, x.discount,
           (x.sold_at at time zone p_tz)::date as d,
           coalesce((select sum(i.qty * coalesce(i.cost_snapshot, 0)) from public.sale_items i where i.sale_id = x.id), 0) as cogs
    from public.sales x
    where x.branch_id = any(v_b)
      and x.sold_at >= p_from and x.sold_at < p_to
      and (p_seller is null or x.seller_user_id = p_seller)
      and (p_payment is null or x.payment::text = p_payment)
  ),
  k as (
    select jsonb_build_object(
      'invoices',   count(*) filter (where status = 'active'),
      'gross',      coalesce(sum(total + discount) filter (where status = 'active'), 0),
      'discount',   coalesce(sum(discount) filter (where status = 'active'), 0),
      'net',        coalesce(sum(total) filter (where status = 'active'), 0),
      'cogs',       coalesce(sum(cogs) filter (where status = 'active'), 0),
      'avg_invoice', case when count(*) filter (where status = 'active') > 0
                          then coalesce(sum(total) filter (where status = 'active'), 0) / (count(*) filter (where status = 'active'))
                          else 0 end,
      'void_count', count(*) filter (where status = 'void'),
      'void_total', coalesce(sum(total) filter (where status = 'void'), 0)
    ) as j
    from r
  ),
  dd as (
    select coalesce(jsonb_agg(jsonb_build_object(
        'date', to_char(g.d::date, 'YYYY-MM-DD'),
        'invoices', coalesce(a.inv, 0),
        'gross', coalesce(a.gross, 0),
        'discount', coalesce(a.disc, 0),
        'net', coalesce(a.net, 0),
        'cogs', coalesce(a.cogs, 0)
      ) order by g.d), '[]'::jsonb) as j
    from generate_series(d0::timestamp, d1::timestamp, interval '1 day') as g(d)
    left join (
      select d, count(*) as inv, sum(total + discount) as gross, sum(discount) as disc,
             sum(total) as net, sum(cogs) as cogs
      from r where status = 'active' group by d
    ) a on a.d = g.d::date
  ),
  pp as (
    select coalesce(jsonb_agg(jsonb_build_object(
        'payment', payment, 'invoices', inv, 'discount', disc, 'net', net
      ) order by net desc), '[]'::jsonb) as j
    from (
      select payment, count(*) as inv, sum(discount) as disc, sum(total) as net
      from r where status = 'active' group by payment
    ) q
  )
  select k.j, dd.j, pp.j into v_kpis, v_daily, v_pay from k, dd, pp;

  return jsonb_build_object('kpis', v_kpis, 'daily', v_daily, 'by_payment', v_pay);
end $$;
revoke all on function public.report_sales(uuid[], timestamptz, timestamptz, uuid, text, text) from public, anon;
grant execute on function public.report_sales(uuid[], timestamptz, timestamptz, uuid, text, text) to authenticated;

-- ---------- 3) تقرير المنتجات ----------
-- الإيراد = حصة البند من صافي الفاتورة (بعد توزيع الخصم بالتناسب)، فمجموع
-- إيرادات المنتجات = صافي المبيعات. المنتجات النشطة التي لم تُبَع تظهر بصفر
-- (لتغذية «الأقل مبيعاً»).
create or replace function public.report_products(
  p_branches uuid[],
  p_from timestamptz,
  p_to timestamptz,
  p_category uuid default null,
  p_seller uuid default null
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_b uuid[];
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_b := public._rpt_branches(p_branches);
  if coalesce(array_length(v_b, 1), 0) = 0 then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with s as (
    select x.id, x.total
    from public.sales x
    where x.branch_id = any(v_b) and x.status = 'active'
      and x.sold_at >= p_from and x.sold_at < p_to
      and (p_seller is null or x.seller_user_id = p_seller)
  ),
  it as (
    select i.product_id, i.name_snapshot, i.qty,
           i.price_snapshot * i.qty as line_gross,
           coalesce(i.cost_snapshot, 0) * i.qty as line_cost,
           s.total,
           sum(i.price_snapshot * i.qty) over (partition by i.sale_id) as sale_gross
    from public.sale_items i
    join s on s.id = i.sale_id
  ),
  agg as (
    select product_id,
           max(name_snapshot) as snap_name,
           sum(qty) as qty,
           sum(line_gross) as gross,
           sum(case when sale_gross > 0 then line_gross * total / sale_gross else 0 end) as revenue,
           sum(line_cost) as cogs
    from it
    group by product_id
  ),
  base as (
    select p.id, p.name, p.category_id
    from public.products p
    where p.org_id in (select org_id from public.branches where id = any(v_b))
      and (p.is_active or p.id in (select product_id from agg where product_id is not null))
  ),
  res as (
    select b.id as product_id, b.name, b.category_id,
           coalesce(a.qty, 0) as qty, coalesce(a.gross, 0) as gross,
           coalesce(a.revenue, 0) as revenue, coalesce(a.cogs, 0) as cogs
    from base b
    left join agg a on a.product_id = b.id
    where p_category is null or b.category_id = p_category
    union all
    select null::uuid, a.snap_name, null::uuid, a.qty, a.gross, a.revenue, a.cogs
    from agg a
    where a.product_id is null and p_category is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'product_id', r.product_id,
      'name', r.name,
      'category_id', r.category_id,
      'category', c.name,
      'qty', r.qty,
      'gross', r.gross,
      'revenue', r.revenue,
      'cogs', r.cogs,
      'profit', r.revenue - r.cogs,
      'margin', case when r.revenue > 0 then round(((r.revenue - r.cogs) / r.revenue * 100)::numeric, 2) else 0 end
    ) order by r.qty desc, r.revenue desc), '[]'::jsonb)
  into v_rows
  from res r
  left join public.categories c on c.id = r.category_id;

  return v_rows;
end $$;
revoke all on function public.report_products(uuid[], timestamptz, timestamptz, uuid, uuid) from public, anon;
grant execute on function public.report_products(uuid[], timestamptz, timestamptz, uuid, uuid) to authenticated;

-- ---------- 4) تقرير البائعين (يشمل المالك إن باع) ----------
create or replace function public.report_sellers(
  p_branches uuid[],
  p_from timestamptz,
  p_to timestamptz
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_b uuid[];
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_b := public._rpt_branches(p_branches);
  if coalesce(array_length(v_b, 1), 0) = 0 then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with s as (
    select x.id, x.org_id, x.seller_user_id, x.seller_name, x.sold_at, x.total, x.discount,
           coalesce((select sum(i.qty * coalesce(i.cost_snapshot, 0)) from public.sale_items i where i.sale_id = x.id), 0) as cogs
    from public.sales x
    where x.branch_id = any(v_b) and x.status = 'active'
      and x.sold_at >= p_from and x.sold_at < p_to
  ),
  g as (
    select seller_user_id,
           (array_agg(seller_name order by sold_at desc))[1] as last_name,
           (array_agg(org_id order by sold_at desc))[1] as org_id,
           count(*) as invoices,
           sum(total + discount) as gross,
           sum(discount) as discount,
           sum(total) as net,
           sum(cogs) as cogs
    from s
    group by seller_user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'seller_user_id', g.seller_user_id,
      'name', coalesce(nullif(m.display_name, ''), nullif(g.last_name, ''), 'بائع'),
      'role', m.role,
      'invoices', g.invoices,
      'gross', g.gross,
      'discount', g.discount,
      'net', g.net,
      'avg_invoice', case when g.invoices > 0 then g.net / g.invoices else 0 end,
      'cogs', g.cogs,
      'profit', g.net - g.cogs
    ) order by g.net desc), '[]'::jsonb)
  into v_rows
  from g
  left join public.memberships m on m.user_id = g.seller_user_id and m.org_id = g.org_id;

  return v_rows;
end $$;
revoke all on function public.report_sellers(uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.report_sellers(uuid[], timestamptz, timestamptz) to authenticated;

-- ---------- 5) تقرير الفروع (صف لكل فرع مختار حتى لو بلا مبيعات) ----------
create or replace function public.report_branches(
  p_branches uuid[],
  p_from timestamptz,
  p_to timestamptz
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_b uuid[];
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_b := public._rpt_branches(p_branches);
  if coalesce(array_length(v_b, 1), 0) = 0 then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with s as (
    select x.id, x.branch_id, x.total, x.discount, x.status::text as status,
           coalesce((select sum(i.qty * coalesce(i.cost_snapshot, 0)) from public.sale_items i where i.sale_id = x.id), 0) as cogs
    from public.sales x
    where x.branch_id = any(v_b) and x.sold_at >= p_from and x.sold_at < p_to
  ),
  sa as (
    select branch_id,
           count(*) filter (where status = 'active') as invoices,
           coalesce(sum(discount) filter (where status = 'active'), 0) as discount,
           coalesce(sum(total) filter (where status = 'active'), 0) as net,
           coalesce(sum(cogs) filter (where status = 'active'), 0) as cogs,
           count(*) filter (where status = 'void') as void_count
    from s group by branch_id
  ),
  ex as (
    select branch_id, sum(amount) as amt from public.expenses
    where branch_id = any(v_b) and spent_at >= p_from and spent_at < p_to group by branch_id
  ),
  pu as (
    select branch_id, sum(total_cost) as amt from public.purchases
    where branch_id = any(v_b) and purchased_at >= p_from and purchased_at < p_to group by branch_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'branch_id', b.id,
      'name', b.name,
      'invoices', coalesce(sa.invoices, 0),
      'discount', coalesce(sa.discount, 0),
      'net', coalesce(sa.net, 0),
      'avg_invoice', case when coalesce(sa.invoices, 0) > 0 then sa.net / sa.invoices else 0 end,
      'cogs', coalesce(sa.cogs, 0),
      'gross_profit', coalesce(sa.net, 0) - coalesce(sa.cogs, 0),
      'expenses', coalesce(ex.amt, 0),
      'purchases', coalesce(pu.amt, 0),
      'net_profit', coalesce(sa.net, 0) - coalesce(sa.cogs, 0) - coalesce(ex.amt, 0),
      'void_count', coalesce(sa.void_count, 0)
    ) order by coalesce(sa.net, 0) desc, b.name), '[]'::jsonb)
  into v_rows
  from public.branches b
  left join sa on sa.branch_id = b.id
  left join ex on ex.branch_id = b.id
  left join pu on pu.branch_id = b.id
  where b.id = any(v_b);

  return v_rows;
end $$;
revoke all on function public.report_branches(uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.report_branches(uuid[], timestamptz, timestamptz) to authenticated;

-- ---------- 6) التقرير المالي: قائمة دخل للفترة + الفترة السابقة للمقارنة ----------
create or replace function public.report_financial(
  p_branches uuid[],
  p_from timestamptz,
  p_to timestamptz,
  p_prev_from timestamptz default null,
  p_prev_to timestamptz default null
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_b uuid[];
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_b := public._rpt_branches(p_branches);
  if coalesce(array_length(v_b, 1), 0) = 0 then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'cur', public._rpt_income(v_b, p_from, p_to),
    'prev', case when p_prev_from is not null and p_prev_to is not null
                 then public._rpt_income(v_b, p_prev_from, p_prev_to) else null end
  );
end $$;
revoke all on function public.report_financial(uuid[], timestamptz, timestamptz, timestamptz, timestamptz) from public, anon;
grant execute on function public.report_financial(uuid[], timestamptz, timestamptz, timestamptz, timestamptz) to authenticated;

-- ---------- 7) تقرير المخزون: القيمة الحالية + التنبيهات + الحركة خلال الفترة ----------
-- المخزون لقطة حالية (لا تتأثر بالفترة)؛ الفترة تخص الحركة فقط.
create or replace function public.report_inventory(
  p_branches uuid[],
  p_from timestamptz,
  p_to timestamptz
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_b uuid[];
  v_items jsonb; v_moves jsonb; v_reasons jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_b := public._rpt_branches(p_branches);
  if coalesce(array_length(v_b, 1), 0) = 0 then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'branch_id', t.branch_id,
      'branch', t.branch_name,
      'kind', t.kind,
      'item_id', t.item_id,
      'name', t.name,
      'unit', t.unit,
      'qty', t.qty,
      'avg_cost', t.avg_cost,
      'value', t.qty * t.avg_cost,
      'min_level', t.min_level,
      'low', t.qty <= t.min_level
    ) order by t.branch_name, t.name), '[]'::jsonb)
  into v_items
  from (
    select bs.branch_id, br.name as branch_name, bs.kind::text as kind,
           coalesce(bs.ingredient_id, bs.product_id) as item_id,
           coalesce(i.name, p.name, '—') as name,
           case when bs.kind::text = 'ingredient' then i.unit else null end as unit,
           coalesce(bs.qty, 0) as qty,
           coalesce(bs.avg_cost, 0) as avg_cost,
           coalesce(case when bs.kind::text = 'ingredient' then i.min_level else p.min_level end, 0) as min_level
    from public.branch_stock bs
    join public.branches br on br.id = bs.branch_id
    left join public.ingredients i on i.id = bs.ingredient_id and bs.kind::text = 'ingredient'
    left join public.products p on p.id = bs.product_id and bs.kind::text = 'product'
    where bs.branch_id = any(v_b)
      and (bs.kind::text = 'ingredient' or p.track_stock)
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', m.kind, 'item_id', m.item_id, 'name', m.name, 'unit', m.unit,
      'in_qty', m.in_qty, 'out_qty', m.out_qty, 'moves', m.moves
    ) order by (m.in_qty + m.out_qty) desc, m.name), '[]'::jsonb)
  into v_moves
  from (
    select sm.kind::text as kind,
           coalesce(sm.ingredient_id, sm.product_id) as item_id,
           coalesce(i.name, p.name, '—') as name,
           case when sm.kind::text = 'ingredient' then i.unit else null end as unit,
           coalesce(sum(sm.delta) filter (where sm.delta > 0), 0) as in_qty,
           coalesce(-sum(sm.delta) filter (where sm.delta < 0), 0) as out_qty,
           count(*) as moves
    from public.stock_movements sm
    left join public.ingredients i on i.id = sm.ingredient_id and sm.kind::text = 'ingredient'
    left join public.products p on p.id = sm.product_id and sm.kind::text = 'product'
    where sm.branch_id = any(v_b) and sm.created_at >= p_from and sm.created_at < p_to
    group by sm.kind::text, coalesce(sm.ingredient_id, sm.product_id), coalesce(i.name, p.name, '—'),
             case when sm.kind::text = 'ingredient' then i.unit else null end
  ) m;

  select coalesce(jsonb_agg(jsonb_build_object(
      'reason', r.reason, 'in_qty', r.in_qty, 'out_qty', r.out_qty, 'moves', r.moves
    ) order by r.moves desc), '[]'::jsonb)
  into v_reasons
  from (
    select sm.reason::text as reason,
           coalesce(sum(sm.delta) filter (where sm.delta > 0), 0) as in_qty,
           coalesce(-sum(sm.delta) filter (where sm.delta < 0), 0) as out_qty,
           count(*) as moves
    from public.stock_movements sm
    where sm.branch_id = any(v_b) and sm.created_at >= p_from and sm.created_at < p_to
    group by sm.reason::text
  ) r;

  return jsonb_build_object('items', v_items, 'movements', v_moves, 'by_reason', v_reasons);
end $$;
revoke all on function public.report_inventory(uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.report_inventory(uuid[], timestamptz, timestamptz) to authenticated;
