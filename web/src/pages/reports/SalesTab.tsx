import { useMemo, useState } from 'react'
import { AreaChart, type SeriesPoint } from '../../components/charts'
import { f, payLabel } from '../../lib/format'
import { downloadCsv } from '../../lib/csv'
import { num, useReport, type SalesByPayment, type SalesDaily, type SalesReport } from '../../lib/reportApi'
import {
  BarSeries, DataTable, ExportBar, Kpi, Section, State, csvMeta, fileName, fmtInt, sum, useSort,
  type Col, type RCtx,
} from './shared'

const dayLabel = (iso: string) => {
  const [, m, d] = iso.split('-')
  return `${Number(d)}/${Number(m)}`
}

export default function SalesTab({ ctx }: { ctx: RCtx }) {
  const [seller, setSeller] = useState('')
  const [payment, setPayment] = useState('')
  const [mode, setMode] = useState<'line' | 'bar'>('line')

  const { data, loading, error, reload } = useReport<SalesReport>('report_sales', {
    p_branches: ctx.branchIds, p_from: ctx.from, p_to: ctx.to,
    p_seller: seller || null, p_payment: payment || null, p_tz: ctx.tz,
  })

  const daily = useMemo(
    () => (data?.daily ?? []).map((d) => ({ ...d, invoices: num(d.invoices), gross: num(d.gross), discount: num(d.discount), net: num(d.net), cogs: num(d.cogs) })),
    [data],
  )
  const pays = useMemo(
    () => (data?.by_payment ?? []).map((p) => ({ ...p, invoices: num(p.invoices), discount: num(p.discount), net: num(p.net) })),
    [data],
  )
  const k = data?.kpis
  const netTotal = num(k?.net)

  const series: SeriesPoint[] = useMemo(
    () => daily.map((d) => ({ l: dayLabel(d.date), v: d.net, p: d.net - d.cogs, n: d.invoices })),
    [daily],
  )

  const dailyCols: Col<SalesDaily>[] = [
    { key: 'date', label: 'التاريخ', val: (r) => r.date, total: () => 'الإجمالي' },
    { key: 'invoices', label: 'فواتير', kind: 'int', val: (r) => r.invoices, total: (rs) => sum(rs, (r) => r.invoices) },
    { key: 'gross', label: 'الإجمالي', kind: 'money', val: (r) => r.gross, total: (rs) => sum(rs, (r) => r.gross) },
    { key: 'discount', label: 'الخصم', kind: 'money', val: (r) => r.discount, total: (rs) => sum(rs, (r) => r.discount) },
    { key: 'net', label: 'الصافي', kind: 'money', val: (r) => r.net, total: (rs) => sum(rs, (r) => r.net) },
  ]
  const payCols: Col<SalesByPayment>[] = [
    { key: 'payment', label: 'طريقة الدفع', val: (r) => payLabel[r.payment] ?? r.payment, total: () => 'الإجمالي' },
    { key: 'invoices', label: 'فواتير', kind: 'int', val: (r) => r.invoices, total: (rs) => sum(rs, (r) => r.invoices) },
    { key: 'discount', label: 'الخصم', kind: 'money', val: (r) => r.discount, total: (rs) => sum(rs, (r) => r.discount) },
    { key: 'net', label: 'الصافي', kind: 'money', val: (r) => r.net, total: (rs) => sum(rs, (r) => r.net) },
    { key: 'share', label: 'النسبة', kind: 'pct', val: (r) => (netTotal ? (r.net / netTotal) * 100 : 0), total: () => (netTotal ? 100 : 0) },
  ]
  const d = useSort(daily, dailyCols, { key: 'date', dir: -1 })
  const p = useSort(pays, payCols, { key: 'net', dir: -1 })

  const exportCsv = () => {
    if (!k) return
    downloadCsv(fileName(ctx, 'sales'), csvMeta(ctx, 'تقرير المبيعات'), [
      {
        title: 'ملخص',
        headers: ['المؤشر', 'القيمة'],
        rows: [
          ['عدد الفواتير', num(k.invoices)], ['صافي المبيعات', num(k.net)], ['الخصومات', num(k.discount)],
          ['متوسط الفاتورة', num(k.avg_invoice)], ['الفواتير الملغاة (عدد)', num(k.void_count)], ['الفواتير الملغاة (قيمة)', num(k.void_total)],
        ],
      },
      { title: 'التفصيل اليومي', headers: dailyCols.map((c) => c.label), rows: d.sorted.map((r) => dailyCols.map((c) => c.val(r))) },
      { title: 'حسب طريقة الدفع', headers: payCols.map((c) => c.label), rows: p.sorted.map((r) => payCols.map((c) => c.val(r))) },
    ])
  }

  return (
    <>
      <div className="rp-filters">
        <label htmlFor="rs-seller">البائع</label>
        <select id="rs-seller" value={seller} onChange={(e) => setSeller(e.target.value)}>
          <option value="">الكل</option>
          {ctx.sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <label htmlFor="rs-pay">الدفع</label>
        <select id="rs-pay" value={payment} onChange={(e) => setPayment(e.target.value)}>
          <option value="">الكل</option>
          {Object.entries(payLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <ExportBar onCsv={exportCsv} disabled={!k} />
      </div>

      <State loading={loading} error={error} onRetry={reload}>
        {k && (
          <>
            <div className="kp">
              <Kpi label="عدد الفواتير" value={fmtInt(num(k.invoices))} />
              <Kpi label="صافي المبيعات" value={f(num(k.net))} sub={`قبل الخصم ${f(num(k.gross))}`} />
              <Kpi label="الخصومات" value={f(num(k.discount))} />
              <Kpi label="متوسط الفاتورة" value={f(num(k.avg_invoice))} />
              <Kpi label="الفواتير الملغاة" value={fmtInt(num(k.void_count))} sub={num(k.void_count) ? `قيمتها ${f(num(k.void_total))} (غير محسوبة)` : undefined} />
            </div>

            <div className="card rp-chartbox" style={{ marginTop: 14 }}>
              <div className="rp-chead">
                <h3>المبيعات اليومية</h3>
                <div className="tabs rp-noprint">
                  <button type="button" className={mode === 'line' ? 'on' : ''} onClick={() => setMode('line')}>خط</button>
                  <button type="button" className={mode === 'bar' ? 'on' : ''} onClick={() => setMode('bar')}>أعمدة</button>
                </div>
              </div>
              {series.length ? (mode === 'line' ? <AreaChart r={series} /> : <BarSeries r={series} />) : <div className="empty">لا توجد بيانات</div>}
              {mode === 'line' && (
                <div className="rp-leg"><span><s style={{ background: '#f2a516' }} />صافي المبيعات</span><span><s style={{ background: '#1f9d6a' }} />الربح</span></div>
              )}
            </div>

            <Section title="التفصيل اليومي">
              <DataTable cols={dailyCols} rows={d.sorted} sort={d.sort} onSort={d.onSort} rowKey={(r) => r.date} />
            </Section>
            <Section title="حسب طريقة الدفع">
              <DataTable cols={payCols} rows={p.sorted} sort={p.sort} onSort={p.onSort} rowKey={(r) => r.payment} />
            </Section>
          </>
        )}
      </State>
    </>
  )
}
