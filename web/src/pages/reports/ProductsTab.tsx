import { useMemo, useState } from 'react'
import { f } from '../../lib/format'
import { downloadCsv } from '../../lib/csv'
import { num, useReport, type ProductRow } from '../../lib/reportApi'
import {
  DataTable, ExportBar, HBars, Kpi, Section, State, csvMeta, fileName, fmtInt, fmtPct, fmtQty, sum, useSort,
  type Col, type RCtx,
} from './shared'

type Metric = 'qty' | 'revenue' | 'profit'
const METRIC_LABEL: Record<Metric, string> = { qty: 'الكمية', revenue: 'الإيراد', profit: 'الربح' }

export default function ProductsTab({ ctx }: { ctx: RCtx }) {
  const [category, setCategory] = useState('')
  const [seller, setSeller] = useState('')
  const [metric, setMetric] = useState<Metric>('qty')

  const { data, loading, error, reload } = useReport<ProductRow[]>('report_products', {
    p_branches: ctx.branchIds, p_from: ctx.from, p_to: ctx.to,
    p_category: category || null, p_seller: seller || null,
  })

  const rows = useMemo<ProductRow[]>(
    () => (data ?? []).map((r) => ({ ...r, qty: num(r.qty), gross: num(r.gross), revenue: num(r.revenue), cogs: num(r.cogs), profit: num(r.profit), margin: num(r.margin) })),
    [data],
  )

  const cols: Col<ProductRow>[] = [
    { key: 'name', label: 'المنتج', val: (r) => r.name, total: () => 'الإجمالي' },
    { key: 'category', label: 'القسم', val: (r) => r.category ?? '—' },
    { key: 'qty', label: 'الكمية', kind: 'qty', val: (r) => r.qty, total: (rs) => sum(rs, (r) => r.qty) },
    { key: 'revenue', label: 'الإيراد', kind: 'money', val: (r) => r.revenue, total: (rs) => sum(rs, (r) => r.revenue) },
    { key: 'cogs', label: 'التكلفة', kind: 'money', val: (r) => r.cogs, total: (rs) => sum(rs, (r) => r.cogs) },
    { key: 'profit', label: 'الربح', kind: 'money', signed: true, val: (r) => r.profit, total: (rs) => sum(rs, (r) => r.profit) },
    {
      key: 'margin', label: 'الهامش %', kind: 'pct', signed: true, val: (r) => (r.revenue > 0 ? r.margin : 0),
      total: (rs) => { const rv = sum(rs, (r) => r.revenue); return rv > 0 ? (sum(rs, (r) => r.profit) / rv) * 100 : 0 },
    },
  ]
  const t = useSort(rows, cols, { key: 'qty', dir: -1 })

  const val = (r: ProductRow) => r[metric]
  const fmt = (v: number) => (metric === 'qty' ? fmtQty(v) : f(v))
  const top = useMemo(() => [...rows].filter((r) => r.qty > 0).sort((a, b) => val(b) - val(a)).slice(0, 10), [rows, metric]) // eslint-disable-line react-hooks/exhaustive-deps
  const bottom = useMemo(() => [...rows].sort((a, b) => val(a) - val(b) || a.name.localeCompare(b.name, 'ar')).slice(0, 10), [rows, metric]) // eslint-disable-line react-hooks/exhaustive-deps
  const toBars = (list: ProductRow[]) =>
    list.map((r, i) => ({ key: (r.product_id ?? r.name) + i, label: r.name, value: val(r), extra: `${fmtQty(r.qty)} قطعة · ${f(r.revenue)} · ربح ${f(r.profit)}` }))

  const exportCsv = () =>
    downloadCsv(fileName(ctx, 'products'), [
      ...csvMeta(ctx, 'تقرير المنتجات'),
      ['القسم', ctx.categories.find((c) => c.id === category)?.name ?? 'الكل'],
      ['البائع', ctx.sellers.find((s) => s.id === seller)?.name ?? 'الكل'],
    ], [{ headers: cols.map((c) => c.label), rows: t.sorted.map((r) => cols.map((c) => c.val(r))) }])

  const totalRev = sum(rows, (r) => r.revenue)
  const sold = rows.filter((r) => r.qty > 0).length

  return (
    <>
      <div className="rp-filters">
        <label htmlFor="rp-cat">القسم</label>
        <select id="rp-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">كل الأقسام</option>
          {ctx.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label htmlFor="rp-sel">البائع</label>
        <select id="rp-sel" value={seller} onChange={(e) => setSeller(e.target.value)}>
          <option value="">الكل</option>
          {ctx.sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <label htmlFor="rp-met">ترتيب حسب</label>
        <select id="rp-met" value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
          {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => <option key={m} value={m}>{METRIC_LABEL[m]}</option>)}
        </select>
        <ExportBar onCsv={exportCsv} disabled={!data} />
      </div>

      <State loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <div className="kp">
              <Kpi label="أصناف بيعت" value={fmtInt(sold)} sub={`من ${fmtInt(rows.length)} صنف`} />
              <Kpi label="إجمالي القطع" value={fmtQty(sum(rows, (r) => r.qty))} />
              <Kpi label="الإيراد (بعد الخصم)" value={f(totalRev)} />
              <Kpi label="الربح" value={f(sum(rows, (r) => r.profit))} neg={sum(rows, (r) => r.profit) < 0}
                sub={totalRev > 0 ? `هامش ${fmtPct((sum(rows, (r) => r.profit) / totalRev) * 100)}` : undefined} />
            </div>

            <div className="rp-two" style={{ marginTop: 14 }}>
              <div className="card rp-chartbox">
                <div className="rp-chead"><h3>الأكثر مبيعًا (أعلى 10 — {METRIC_LABEL[metric]})</h3></div>
                <HBars rows={toBars(top)} fmt={fmt} />
              </div>
              <div className="card rp-chartbox">
                <div className="rp-chead"><h3>الأقل مبيعًا (أدنى 10 — {METRIC_LABEL[metric]})</h3></div>
                <HBars rows={toBars(bottom)} fmt={fmt} />
              </div>
            </div>

            <Section title="جدول المنتجات" note="الإيراد بعد توزيع خصم الفاتورة على بنودها بالتناسب، فمجموعه = صافي المبيعات. التكلفة من تكلفة لحظة البيع. المنتجات النشطة التي لم تُبَع تظهر بصفر.">
              <DataTable cols={cols} rows={t.sorted} sort={t.sort} onSort={t.onSort} rowKey={(r, i) => (r.product_id ?? r.name) + i} />
            </Section>
          </>
        )}
      </State>
    </>
  )
}
