import { f } from '../../lib/format'
import { num, useReport, type FinancialReport, type Income } from '../../lib/reportApi'
import { ExportBar, Section, State, exportReport, fmtPct, type ExportFmt, type RCtx } from './shared'

type Line = { key: string; label: string; get: (i: Income) => number; kind: 'plain' | 'sub' | 'total' | 'memo'; cost?: boolean; sign?: string }

const LINES: Line[] = [
  { key: 'net', label: 'الإيرادات (صافي المبيعات)', get: (i) => i.net, kind: 'plain' },
  { key: 'cogs', label: 'تكلفة البضاعة المباعة (COGS)', get: (i) => i.cogs, kind: 'plain', cost: true, sign: '−' },
  { key: 'gp', label: 'مجمل الربح', get: (i) => i.gross_profit, kind: 'sub' },
  { key: 'exp', label: 'المصروفات', get: (i) => i.expenses, kind: 'plain', cost: true, sign: '−' },
  { key: 'np', label: 'صافي الربح', get: (i) => i.net_profit, kind: 'total' },
]
const MEMO: Line[] = [
  { key: 'gross', label: 'المبيعات قبل الخصم', get: (i) => i.gross, kind: 'memo' },
  { key: 'disc', label: 'الخصومات', get: (i) => i.discount, kind: 'memo', cost: true },
  { key: 'cnt', label: 'عدد الفواتير', get: (i) => i.sales_count, kind: 'memo' },
  { key: 'pur', label: 'المشتريات (للعلم — لا تدخل في الربح)', get: (i) => i.purchases, kind: 'memo', cost: true },
]

function DeltaCell({ cur, prev, cost }: { cur: number; prev: number | null; cost?: boolean }) {
  if (prev === null) return <td className="rp-n">—</td>
  const d = cur - prev
  if (!prev) return <td className="rp-n">{d === 0 ? '0%' : 'جديد'}</td>
  const p = (d / Math.abs(prev)) * 100
  const good = cost ? d <= 0 : d >= 0
  return <td className={'rp-n ' + (d === 0 ? '' : good ? 'rp-pos' : 'rp-neg')}>{d > 0 ? '▲' : d < 0 ? '▼' : ''} {fmtPct(Math.abs(p))}</td>
}

export default function FinancialTab({ ctx }: { ctx: RCtx }) {
  const { data, loading, error, reload } = useReport<FinancialReport>('report_financial', {
    p_branches: ctx.branchIds, p_from: ctx.from, p_to: ctx.to, p_prev_from: ctx.prevFrom, p_prev_to: ctx.prevTo,
  })

  const norm = (i: Income | null): Income | null =>
    i && {
      ...i, sales_count: num(i.sales_count), gross: num(i.gross), discount: num(i.discount), net: num(i.net), cogs: num(i.cogs),
      gross_profit: num(i.gross_profit), expenses: num(i.expenses), purchases: num(i.purchases), net_profit: num(i.net_profit),
      expenses_by_category: (i.expenses_by_category ?? []).map((c) => ({ category: c.category, amount: num(c.amount) })),
    }
  const cur = norm(data?.cur ?? null)
  const prev = norm(data?.prev ?? null)

  const doExport = (fmt: ExportFmt) => {
    if (!cur) return
    const all = [...LINES, ...MEMO]
    return exportReport(fmt, ctx, 'financial', 'التقرير المالي', [
      {
        title: 'قائمة الدخل',
        headers: ['البند', 'الفترة الحالية', 'الفترة السابقة', 'الفرق', 'التغيّر %'],
        fmts: ['text', 'qty', 'qty', 'qty', 'pct'],
        rows: all.map((l) => {
          const c = l.get(cur), p = prev ? l.get(prev) : null
          return [l.label, c, p, p === null ? null : c - p, p ? ((c - p) / Math.abs(p)) * 100 : null]
        }),
      },
      {
        title: 'المصروفات حسب التصنيف',
        headers: ['التصنيف', 'المبلغ'],
        fmts: ['text', 'money'],
        rows: cur.expenses_by_category.map((c) => [c.category, c.amount]),
        totals: ['الإجمالي', cur.expenses],
      },
    ], [['الفترة السابقة', ctx.prevFrom.slice(0, 10) + ' → ' + ctx.prevTo.slice(0, 10)]])
  }

  const margin = (i: Income | null, v: number) => (i && i.net > 0 ? fmtPct((v / i.net) * 100) : '—')

  const row = (l: Line) => {
    if (!cur) return null
    const c = l.get(cur), p = prev ? l.get(prev) : null
    const money = l.key !== 'cnt'
    const show = (v: number) => (money ? f(v) : Math.round(v).toLocaleString('en-US'))
    const cls = l.kind === 'total' ? 'rp-tot' : l.kind === 'sub' ? 'rp-tot rp-sub-row' : undefined
    return (
      <tr key={l.key} className={cls}>
        <td>{l.sign && <span className="mu">{l.sign} </span>}{l.label}</td>
        <td className={'rp-n' + (money && c < 0 ? ' rp-neg' : '')}>{show(c)}</td>
        <td className="rp-n">{p === null ? '—' : show(p)}</td>
        <td className="rp-n">{p === null ? '—' : show(c - p)}</td>
        <DeltaCell cur={c} prev={p} cost={l.cost} />
      </tr>
    )
  }

  return (
    <>
      <div className="rp-filters"><ExportBar onExport={doExport} disabled={!cur} /></div>
      <State loading={loading} error={error} onRetry={reload}>
        {cur && (
          <>
            <div className="kp">
              <div className="card kc"><small>صافي الربح</small><b className={cur.net_profit < 0 ? 'rp-neg' : undefined}>{f(cur.net_profit)}</b><small className="rp-sub">هامش {margin(cur, cur.net_profit)}</small></div>
              <div className="card kc"><small>مجمل الربح</small><b>{f(cur.gross_profit)}</b><small className="rp-sub">هامش {margin(cur, cur.gross_profit)}</small></div>
              <div className="card kc"><small>الإيرادات</small><b>{f(cur.net)}</b></div>
              <div className="card kc"><small>المصروفات</small><b>{f(cur.expenses)}</b></div>
            </div>

            <Section title="قائمة الدخل" note="مقارنة بفترة سابقة بنفس الطول مباشرةً قبل الفترة المختارة.">
              <div className="card tw rp-tw">
                <table className="rp-table">
                  <thead>
                    <tr><th>البند</th><th className="rp-n">الفترة الحالية</th><th className="rp-n">الفترة السابقة</th><th className="rp-n">الفرق</th><th className="rp-n">التغيّر %</th></tr>
                  </thead>
                  <tbody>
                    {LINES.map(row)}
                    <tr><td colSpan={5} className="mu small">للعلم</td></tr>
                    {MEMO.map(row)}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section title="المصروفات حسب التصنيف">
              <div className="card tw rp-tw">
                <table className="rp-table">
                  <thead><tr><th>التصنيف</th><th className="rp-n">المبلغ</th><th className="rp-n">النسبة</th></tr></thead>
                  <tbody>
                    {cur.expenses_by_category.map((c) => (
                      <tr key={c.category}><td>{c.category}</td><td className="rp-n">{f(c.amount)}</td><td className="rp-n">{cur.expenses ? fmtPct((c.amount / cur.expenses) * 100) : '—'}</td></tr>
                    ))}
                    {!cur.expenses_by_category.length && <tr><td colSpan={3} className="empty">لا توجد مصروفات في هذه الفترة</td></tr>}
                  </tbody>
                </table>
              </div>
            </Section>
          </>
        )}
      </State>
    </>
  )
}
