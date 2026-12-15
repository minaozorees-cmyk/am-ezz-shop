import { useMemo } from 'react'
import { f } from '../../lib/format'
import { num, useReport, type SellerRow } from '../../lib/reportApi'
import { DataTable, ExportBar, HBars, Kpi, Section, State, exportReport, fmtInt, sum, tableSection, useSort, type Col, type ExportFmt, type RCtx } from './shared'

const ROLE: Record<string, string> = { owner: 'المالك', manager: 'مدير', seller: 'بائع' }

export default function SellersTab({ ctx }: { ctx: RCtx }) {
  const { data, loading, error, reload } = useReport<SellerRow[]>('report_sellers', {
    p_branches: ctx.branchIds, p_from: ctx.from, p_to: ctx.to,
  })

  const rows = useMemo<SellerRow[]>(
    () => (data ?? []).map((r) => ({ ...r, invoices: num(r.invoices), gross: num(r.gross), discount: num(r.discount), net: num(r.net), avg_invoice: num(r.avg_invoice), cogs: num(r.cogs), profit: num(r.profit) })),
    [data],
  )
  const totalNet = sum(rows, (r) => r.net)
  // الترتيب حسب صافي المبيعات (الأداء) ثابت للرقم التسلسلي مهما غيّر المستخدم ترتيب الجدول
  const rank = useMemo(() => new Map([...rows].sort((a, b) => b.net - a.net).map((r, i) => [r.seller_user_id, i + 1])), [rows])

  const cols: Col<SellerRow>[] = [
    { key: 'rank', label: '#', kind: 'int', val: (r) => rank.get(r.seller_user_id) ?? 0 },
    {
      key: 'name', label: 'البائع', val: (r) => r.name,
      show: (r) => <>{r.name}{r.role === 'owner' && <span className="rp-badge">{ROLE.owner}</span>}{r.role === 'manager' && <span className="rp-badge">{ROLE.manager}</span>}</>,
      total: () => 'الإجمالي',
    },
    { key: 'invoices', label: 'فواتير', kind: 'int', val: (r) => r.invoices, total: (rs) => sum(rs, (r) => r.invoices) },
    { key: 'net', label: 'الإجمالي (صافي)', kind: 'money', val: (r) => r.net, total: (rs) => sum(rs, (r) => r.net) },
    { key: 'avg', label: 'متوسط الفاتورة', kind: 'money', val: (r) => r.avg_invoice, total: (rs) => { const n = sum(rs, (r) => r.invoices); return n ? sum(rs, (r) => r.net) / n : 0 } },
    { key: 'discount', label: 'الخصومات', kind: 'money', val: (r) => r.discount, total: (rs) => sum(rs, (r) => r.discount) },
    { key: 'cogs', label: 'COGS', kind: 'money', val: (r) => r.cogs, total: (rs) => sum(rs, (r) => r.cogs) },
    { key: 'profit', label: 'الربح', kind: 'money', signed: true, val: (r) => r.profit, total: (rs) => sum(rs, (r) => r.profit) },
    { key: 'share', label: 'حصته', kind: 'pct', val: (r) => (totalNet ? (r.net / totalNet) * 100 : 0), total: () => (totalNet ? 100 : 0) },
  ]
  const t = useSort(rows, cols, { key: 'rank', dir: 1 })

  const doExport = (fmt: ExportFmt) => {
    const sec = tableSection('البائعون', cols, t.sorted)
    sec.rows = t.sorted.map((r) => cols.map((c) => (c.key === 'name' ? r.name + (r.role === 'owner' ? ' (المالك)' : '') : c.val(r))))
    return exportReport(fmt, ctx, 'sellers', 'تقرير البائعين', [sec])
  }

  const best = [...rows].sort((a, b) => b.net - a.net)[0]

  return (
    <>
      <div className="rp-filters"><ExportBar onExport={doExport} disabled={!data} /></div>
      <State loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <div className="kp">
              <Kpi label="عدد البائعين (باعوا)" value={fmtInt(rows.length)} />
              <Kpi label="صافي المبيعات" value={f(totalNet)} />
              <Kpi label="الأعلى أداءً" value={best ? best.name : '—'} sub={best ? f(best.net) : undefined} />
            </div>
            <div className="card rp-chartbox" style={{ marginTop: 14 }}>
              <div className="rp-chead"><h3>ترتيب الأداء (صافي المبيعات)</h3></div>
              <HBars
                rows={[...rows].sort((a, b) => b.net - a.net).slice(0, 12).map((r) => ({ key: r.seller_user_id, label: r.name, value: r.net, extra: `${fmtInt(r.invoices)} فاتورة · ربح ${f(r.profit)}` }))}
                fmt={f}
              />
            </div>
            <Section title="تفصيل البائعين" note="يشمل المالك إن باع. الفواتير الملغاة غير محسوبة.">
              <DataTable cols={cols} rows={t.sorted} sort={t.sort} onSort={t.onSort} rowKey={(r) => r.seller_user_id} />
            </Section>
          </>
        )}
      </State>
    </>
  )
}
