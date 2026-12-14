import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { DAY, startOfToday } from './format'
import type { SeriesPoint } from '../components/charts'

export type Summary = {
  sales_count: number
  gross: number
  discount: number
  net: number
  cogs: number
  gross_profit: number
  expenses: number
  purchases: number
  net_profit: number
  by_payment: Record<string, number>
}

type SaleRow = { id: string; seq_no: number; sold_at: string; total: number; payment: string; seller_name: string }
type ItemRow = { sale_id: string; product_id: string | null; name_snapshot: string; qty: number; price_snapshot: number; cost_snapshot: number }
type ProdLite = { id: string; name: string; category_id: string | null; art_key: string | null; image_path: string | null; track_stock: boolean; min_level: number }
type StockRow = { kind: 'ingredient' | 'product'; ingredient_id: string | null; product_id: string | null; qty: number }

export type TopProduct = { key: string; name: string; qty: number; revenue: number; artKey: string | null; imagePath: string | null }
export type StockAlert = { key: string; name: string; qty: number; unit: string; kind: 'product' | 'ingredient'; artKey: string | null; imagePath: string | null }
export type Activity = { key: string; ts: number; kind: 's' | 'b' | 'e'; title: string; detail: string; value: number }

export type DashboardData = {
  cur: Summary
  prev: Summary | null
  monthNet: number
  goal: number
  settings: Record<string, unknown>
  series: SeriesPoint[]
  hours: number[]
  salesCount: number
  byCategory: [string, number][]
  top: TopProduct[]
  sellers: [string, number][]
  alerts: StockAlert[]
  activity: Activity[]
}

const iso = (t: number) => new Date(t).toISOString()

async function summary(ids: string[], a: number, b: number): Promise<Summary> {
  const { data, error } = await supabase.rpc('report_summary', { p_branches: ids, p_from: iso(a), p_to: iso(b) })
  if (error) throw new Error(error.message)
  return data as Summary
}

// PostgREST يحدّ الاستجابة (غالبًا 1000 صف) فنقرأ على دفعات
async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build(i, i + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

function buildSeries(a: number, b: number, sales: SaleRow[], cogs: Map<string, number>): SeriesPoint[] {
  const hourly = b - a <= DAY
  const st = hourly ? a : Math.max(a, b - 31 * DAY)
  const step = hourly ? 36e5 : DAY
  const cnt = Math.max(1, Math.round((b - st) / step))
  const r: SeriesPoint[] = Array.from({ length: cnt }, (_, i) => ({
    l: hourly ? String(i) : new Date(st + i * step).toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric' }),
    v: 0,
    p: 0,
    n: 0,
  }))
  sales.forEach((s) => {
    const i = Math.floor((Date.parse(s.sold_at) - st) / step)
    if (i >= 0 && i < cnt) {
      r[i].v += Number(s.total)
      r[i].p += Number(s.total) - (cogs.get(s.id) ?? 0)
      r[i].n++
    }
  })
  return r
}

async function load(orgId: string, ids: string[], a: number, b: number, withPrev: boolean): Promise<DashboardData> {
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()

  const [cur, prev, month, sales, orgRes, prodRes, catRes, ingRes, stockRes, lastSales, lastBuys, lastExps] = await Promise.all([
    summary(ids, a, b),
    withPrev ? summary(ids, a - (b - a), a) : Promise.resolve(null),
    summary(ids, monthStart, startOfToday() + DAY),
    fetchAll<SaleRow>((from, to) =>
      supabase
        .from('sales')
        .select('id, seq_no, sold_at, total, payment, seller_name')
        .in('branch_id', ids)
        .eq('status', 'active')
        .gte('sold_at', iso(a))
        .lt('sold_at', iso(b))
        .order('sold_at', { ascending: true })
        .order('id')
        .range(from, to),
    ),
    supabase.from('organizations').select('settings').eq('id', orgId).maybeSingle(),
    supabase.from('products').select('id, name, category_id, art_key, image_path, track_stock, min_level').eq('org_id', orgId),
    supabase.from('categories').select('id, name').eq('org_id', orgId),
    supabase.from('ingredients').select('id, name, unit, min_level').eq('org_id', orgId).eq('is_active', true),
    supabase.from('v_branch_stock').select('kind, ingredient_id, product_id, qty').in('branch_id', ids),
    supabase.from('sales').select('id, seq_no, sold_at, total, seller_name').in('branch_id', ids).eq('status', 'active').order('sold_at', { ascending: false }).limit(8),
    supabase.from('purchases').select('id, name_snapshot, qty, total_cost, purchased_at').in('branch_id', ids).order('purchased_at', { ascending: false }).limit(8),
    supabase.from('expenses').select('id, category, amount, note, spent_at').in('branch_id', ids).order('spent_at', { ascending: false }).limit(8),
  ])
  for (const r of [prodRes, catRes, ingRes, stockRes, lastSales, lastBuys, lastExps]) {
    if (r.error) throw new Error(r.error.message)
  }

  // بنود الفواتير (بالتكلفة) على دفعات
  const items: ItemRow[] = []
  const ids60: string[][] = []
  for (let i = 0; i < sales.length; i += 60) ids60.push(sales.slice(i, i + 60).map((s) => s.id))
  for (let i = 0; i < ids60.length; i += 6) {
    const res = await Promise.all(
      ids60.slice(i, i + 6).map((ch) =>
        supabase
          .from('v_sale_items_full')
          .select('sale_id, product_id, name_snapshot, qty, price_snapshot, cost_snapshot')
          .in('sale_id', ch),
      ),
    )
    for (const r of res) {
      if (r.error) throw new Error(r.error.message)
      items.push(...((r.data ?? []) as ItemRow[]))
    }
  }

  const prods = (prodRes.data ?? []) as ProdLite[]
  const prodMap = new Map(prods.map((p) => [p.id, p]))
  const catName = new Map(((catRes.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]))

  const cogs = new Map<string, number>()
  const cat = new Map<string, number>()
  const topMap = new Map<string, TopProduct>()
  items.forEach((i) => {
    const qty = Number(i.qty)
    const revenue = qty * Number(i.price_snapshot)
    cogs.set(i.sale_id, (cogs.get(i.sale_id) ?? 0) + qty * Number(i.cost_snapshot))
    const p = i.product_id ? prodMap.get(i.product_id) : undefined
    const c = (p?.category_id && catName.get(p.category_id)) || 'أخرى'
    cat.set(c, (cat.get(c) ?? 0) + revenue)
    const key = i.product_id ?? i.name_snapshot
    const t = topMap.get(key) ?? { key, name: p?.name ?? i.name_snapshot, qty: 0, revenue: 0, artKey: p?.art_key ?? null, imagePath: p?.image_path ?? null }
    t.qty += qty
    t.revenue += revenue
    topMap.set(key, t)
  })

  const hours = Array<number>(24).fill(0)
  const bySeller = new Map<string, number>()
  sales.forEach((s) => {
    hours[new Date(s.sold_at).getHours()]++
    const k = s.seller_name || 'غير معروف'
    bySeller.set(k, (bySeller.get(k) ?? 0) + Number(s.total))
  })

  // تنبيهات المخزن: مجموع الفروع المختارة
  const ingStock = new Map<string, number>()
  const prodStock = new Map<string, number>()
  ;((stockRes.data ?? []) as StockRow[]).forEach((r) => {
    if (r.kind === 'ingredient' && r.ingredient_id) ingStock.set(r.ingredient_id, (ingStock.get(r.ingredient_id) ?? 0) + Number(r.qty))
    if (r.kind === 'product' && r.product_id) prodStock.set(r.product_id, (prodStock.get(r.product_id) ?? 0) + Number(r.qty))
  })
  const alerts: StockAlert[] = []
  prods.forEach((p) => {
    if (!p.track_stock) return
    const qty = prodStock.get(p.id) ?? 0
    if (qty <= Number(p.min_level)) alerts.push({ key: 'p' + p.id, name: p.name, qty, unit: '', kind: 'product', artKey: p.art_key, imagePath: p.image_path })
  })
  ;((ingRes.data ?? []) as { id: string; name: string; unit: string; min_level: number }[]).forEach((g) => {
    const qty = ingStock.get(g.id) ?? 0
    if (qty <= Number(g.min_level) && (Number(g.min_level) > 0 || ingStock.has(g.id)))
      alerts.push({ key: 'g' + g.id, name: g.name, qty, unit: g.unit, kind: 'ingredient', artKey: null, imagePath: null })
  })

  const activity: Activity[] = [
    ...((lastSales.data ?? []) as { id: string; seq_no: number; sold_at: string; total: number; seller_name: string }[]).map((s) => ({
      key: 's' + s.id, ts: Date.parse(s.sold_at), kind: 's' as const, title: 'فاتورة ' + s.seq_no, detail: s.seller_name, value: Number(s.total),
    })),
    ...((lastBuys.data ?? []) as { id: string; name_snapshot: string; qty: number; total_cost: number; purchased_at: string }[]).map((x) => ({
      key: 'b' + x.id, ts: Date.parse(x.purchased_at), kind: 'b' as const, title: 'توريد ' + x.name_snapshot, detail: Number(x.qty) + ' قطعة', value: -Number(x.total_cost),
    })),
    ...((lastExps.data ?? []) as { id: string; category: string; amount: number; note: string | null; spent_at: string }[]).map((x) => ({
      key: 'e' + x.id, ts: Date.parse(x.spent_at), kind: 'e' as const, title: 'مصروف ' + x.category, detail: x.note ?? '', value: -Number(x.amount),
    })),
  ]
    .sort((p, q) => q.ts - p.ts)
    .slice(0, 8)

  const settings = ((orgRes.data as { settings: Record<string, unknown> | null } | null)?.settings ?? {}) as Record<string, unknown>
  const g = settings.monthly_goal
  const goal = typeof g === 'number' && g > 0 ? g : 30000

  return {
    cur,
    prev,
    monthNet: Number(month.net),
    goal,
    settings,
    series: buildSeries(a, b, sales, cogs),
    hours,
    salesCount: sales.length,
    byCategory: [...cat.entries()].sort((x, y) => y[1] - x[1]),
    top: [...topMap.values()].sort((x, y) => y.revenue - x.revenue).slice(0, 5),
    sellers: [...bySeller.entries()].sort((x, y) => y[1] - x[1]),
    alerts: alerts.slice(0, 8),
    activity,
  }
}

// يجلب كل ما تحتاجه لوحة التحكم للفروع والفترة المحددة. RLS + can_view_finance يقيّدان المالك فقط.
export function useDashboard(orgId: string | undefined, branchIds: string[], a: number, b: number, withPrev: boolean) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const key = branchIds.join(',')

  useEffect(() => {
    if (!orgId || !key) return
    let cancelled = false
    setLoading(true)
    load(orgId, key.split(','), a, b, withPrev)
      .then((d) => {
        if (cancelled) return
        setData(d)
        setError(null)
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setError('تعذّر تحميل التقارير. تأكد من الاتصال ثم أعد المحاولة.')
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [orgId, key, a, b, withPrev, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { data, loading, error, reload }
}
