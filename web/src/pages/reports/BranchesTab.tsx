import { useMemo } from 'react'
import { f } from '../../lib/format'
import { num, useReport, type BranchRow } from '../../lib/reportApi'
import { DataTable, ExportBar, GroupBars, HBars, Kpi, Section, State, exportReport, fmtInt, seriesColor, sum, tableSection, useSort, type Col, type ExportFmt, type RCtx } from './shared'

export default function BranchesTab({ ctx }: { ctx: RCtx }) {
  const { data, loading, error, reload } = useReport<BranchRow[]>('report_branches', {
    p_branches: ctx.branchIds, p_from: ctx.from, p_to: ctx.to,
  })

  const rows = useMemo<BranchRow[]>(
    () => (data ?? []).map((r) => ({
      ...r, invoices: num(r.invoices), discount: num(r.discount), net: num(r.net), avg_invoice: num(r.avg_invoice), cogs: num(r.cogs),
      gross_profit: num(r.gross_profit), expenses: num(r.expenses), purchases: num(r.purchases), net_profit: num(r.net_profit), void_count: num(r.void_count),
    })),
    [data],
  )

  const cols: Col<BranchRow>[] = [
    { key: 'name', label: 'الفرع', val: (r) => r.name, total: () => 'الإجمالي' },
    { key: 'invoices', label: 'فواتير', kind: 'int', val: (r) => r.invoices, total: (rs) => sum(rs, (r) => r.invoices) },
    { key: 'net', label: 'المبيعات (صافي)', kind: 'money', val: (r) => r.net, total: (rs) => sum(rs, (r) => r.net) },
    { key: 'avg', label: 'متوسط الفاتورة', kind: 'money', val: (r) => r.avg_invoice, total: (rs) => { const n = sum(rs, (r) => r.invoices); return n ? sum(rs, (r) => r.net) / n : 0 } },
    { key: 'cogs', label: 'COGS', kind: 'money', val: (r) => r.cogs, total: (rs) => sum(rs, (r) => r.cogs) },
    { key: 'expenses', label: 'المصروفات', kind: 'money', val: (r) => r.expenses, total: (rs) => sum(rs, (r) => r.expenses) },
    { key: 'profit', label: 'صافي الربح', kind: 'money', signed: true, val: (r) => r.net_profit, total: (rs) => sum(rs, (r) => r.net_profit) },
    { key: 'void', label: 'ملغاة', kind: 'int', val: (r) => r.void_count, total: (rs) => sum(rs, (r) => r.void_count) },
  ]
  const t = useSort(rows, cols, { key: 'net', dir: -1 })

  const doExport = (fmt: ExportFmt) => {
    const sec = tableSection('الفروع', cols, t.sorted)
    sec.headers = [...sec.headers, 'المشتريات']
    sec.rows = t.sorted.map((r, i) => [...(sec.rows[i] ?? []), r.purchases])
    sec.fmts = [...(sec.fmts ?? []), 'money']
    if (sec.totals) sec.totals = [...sec.totals, sum(t.sorted, (r) => r.purchases)]
    return exportReport(fmt, ctx, 'branches', 'تقرير الفروع', [sec])
  }

  const ordered = [...rows].sort((a, b) => b.net - a.net)

  return (
    <>
      <div className="rp-filters"><ExportBar onExport={doExport} disabled={!data} /></div>
      <State loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <div className="kp">
              <Kpi label="الفروع" value={fmtInt(rows.length)} sub={rows.length < 2 ? 'اختر «كل الفروع» للمقارنة' : undefined} />
              <Kpi label="المبيعات" value={f(sum(rows, (r) => r.net))} />
              <Kpi label="المصروفات" value={f(sum(rows, (r) => r.expenses))} />
              <Kpi label="صافي الربح" value={f(sum(rows, (r) => r.net_profit))} neg={sum(rows, (r) => r.net_profit) < 0} />
            </div>

            <div className="rp-two" style={{ marginTop: 14 }}>
              <div className="card rp-chartbox">
                <div className="rp-chead"><h3>مقارنة الفروع</h3></div>
                <GroupBars
                  cats={ordered.map((r) => r.name)}
                  series={[
                    { name: 'المبيعات', color: seriesColor(0), values: ordered.map((r) => r.net) },
                    { name: 'المصروفات', color: seriesColor(2), values: ordered.map((r) => r.expenses) },
                    { name: 'صافي الربح', color: seriesColor(1), values: ordered.map((r) => r.net_profit) },
                  ]}
                />
              </div>
              <div className="card rp-chartbox">
                <div className="rp-chead"><h3>ترتيب الفروع (المبيعات)</h3></div>
                <HBars rows={ordered.map((r) => ({ key: r.branch_id, label: r.name, value: r.net, extra: `${fmtInt(r.invoices)} فاتورة · ربح ${f(r.net_profit)}` }))} fmt={f} />
              </div>
            </div>

            <Section title="جدول الفروع" note="صافي الربح = المبيعات − COGS − المصروفات. المصروفات المسجَّلة بدون فرع لا تظهر هنا.">
              <DataTable cols={cols} rows={t.sorted} sort={t.sort} onSort={t.onSort} rowKey={(r) => r.branch_id} />
            </Section>
          </>
        )}
      </State>
    </>
  )
}
