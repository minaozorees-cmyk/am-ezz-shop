import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { f } from '../../lib/format'
import { downloadCsv, type CsvSection } from '../../lib/csv'
import { downloadXlsx } from '../../lib/xlsx'
import type { RRange } from '../../lib/reportRange'
import type { SeriesPoint } from '../../components/charts'

// ---------- سياق مشترك بين التبويبات ----------
export type Opt = { id: string; name: string }
export type RCtx = {
  branchIds: string[]
  range: RRange
  tz: string
  branchLabel: string
  sellers: Opt[]
  categories: Opt[]
  /** من/إلى كنصوص ISO جاهزة للـ RPC */
  from: string
  to: string
  prevFrom: string
  prevTo: string
}

export const csvMeta = (ctx: RCtx, name: string): [string, string][] => [
  ['التقرير', name],
  ['الفترة', ctx.range.label],
  ['الفرع', ctx.branchLabel],
]

export type ExportFmt = 'xlsx' | 'csv'
const fileName = (ctx: RCtx, slug: string, ext: ExportFmt) => `${slug}-${ctx.range.label.replace(/ → /g, '_to_')}.${ext}`

/** تصدير موحّد: نفس الأقسام تخرج Excel أصليًا أو CSV */
export async function exportReport(fmt: ExportFmt, ctx: RCtx, slug: string, name: string, sections: CsvSection[], extraMeta: [string, string][] = []) {
  const meta = [...csvMeta(ctx, name), ...extraMeta]
  if (fmt === 'csv') downloadCsv(fileName(ctx, slug, 'csv'), meta, sections)
  else await downloadXlsx(fileName(ctx, slug, 'xlsx'), meta, sections)
}

// ---------- تنسيق ----------
export type Kind = 'text' | 'money' | 'int' | 'pct' | 'qty'
export const fmtQty = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString('en-US')
export const fmtPct = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US') + '%'
export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US')

export function fmtKind(kind: Kind, v: string | number): string {
  if (typeof v === 'string') return v
  if (kind === 'money') return f(v)
  if (kind === 'int') return fmtInt(v)
  if (kind === 'pct') return fmtPct(v)
  if (kind === 'qty') return fmtQty(v)
  return String(v)
}

// ---------- جدول قابل للترتيب ----------
export type Col<T> = {
  key: string
  label: string
  kind?: Kind
  /** القيمة الخام: للترتيب وللتصدير */
  val: (r: T) => string | number
  /** عرض مخصص بدل التنسيق الافتراضي */
  show?: (r: T) => ReactNode
  /** قيمة صف الإجمالي (اختياري) */
  total?: (rows: T[]) => string | number
  /** يُلوَّن الرقم السالب بالأحمر */
  signed?: boolean
}

export type SortState = { key: string; dir: 1 | -1 }

export function useSort<T>(rows: T[], cols: Col<T>[], def: SortState) {
  const [sort, setSort] = useState<SortState>(def)
  const sorted = useMemo(() => {
    const c = cols.find((x) => x.key === sort.key)
    if (!c) return rows
    return [...rows].sort((a, b) => {
      const x = c.val(a), y = c.val(b)
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ar')
      return r * sort.dir
    })
    // cols تُعاد إنشاؤها كل رسم؛ المفاتيح وحدها تكفي
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort])
  const onSort = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: -1 }))
  return { sorted, sort, onSort }
}

export function DataTable<T>({
  cols, rows, sort, onSort, rowKey, empty = 'لا توجد بيانات في هذه الفترة', totals = true, rowClass,
}: {
  cols: Col<T>[]
  rows: T[]
  sort?: SortState
  onSort?: (key: string) => void
  rowKey: (r: T, i: number) => string
  empty?: string
  totals?: boolean
  rowClass?: (r: T) => string | undefined
}) {
  const hasTotals = totals && rows.length > 0 && cols.some((c) => c.total)
  const cell = (c: Col<T>, r: T): ReactNode => {
    if (c.show) return c.show(r)
    const v = c.val(r)
    const s = fmtKind(c.kind ?? 'text', v)
    return c.signed && typeof v === 'number' && v < 0 ? <span className="rp-neg">{s}</span> : s
  }
  return (
    <div className="card tw rp-tw">
      <table className="rp-table">
        <thead>
          <tr>
            {cols.map((c) => (
              <th
                key={c.key}
                className={(c.kind && c.kind !== 'text' ? 'rp-n ' : '') + (onSort ? 'rp-sortable' : '')}
                onClick={onSort ? () => onSort(c.key) : undefined}
                aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
              >
                {c.label}
                {sort?.key === c.key && <span className="rp-arrow">{sort.dir === 1 ? '▲' : '▼'}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className={rowClass?.(r)}>
              {cols.map((c) => (
                <td key={c.key} className={c.kind && c.kind !== 'text' ? 'rp-n' : ''}>{cell(c, r)}</td>
              ))}
            </tr>
          ))}
          {!rows.length && (
            <tr><td colSpan={cols.length} className="empty">{empty}</td></tr>
          )}
        </tbody>
        {hasTotals && (
          <tfoot>
            <tr className="rp-tot">
              {cols.map((c, i) => {
                if (!c.total) return <td key={c.key}>{i === 0 ? 'الإجمالي' : ''}</td>
                const v = c.total(rows)
                const s = fmtKind(c.kind ?? 'text', v)
                return (
                  <td key={c.key} className={c.kind && c.kind !== 'text' ? 'rp-n' : ''}>
                    {c.signed && typeof v === 'number' && v < 0 ? <span className="rp-neg">{s}</span> : s}
                  </td>
                )
              })}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

/** قسم تصدير من أعمدة جدول (القيم الخام + نوع التنسيق + صف الإجمالي) */
export function tableSection<T>(title: string, cols: Col<T>[], rows: T[], withTotals = true): CsvSection {
  const hasT = withTotals && rows.length > 0 && cols.some((c) => c.total)
  return {
    title,
    headers: cols.map((c) => c.label),
    rows: rows.map((r) => cols.map((c) => c.val(r))),
    fmts: cols.map((c) => c.kind ?? 'text'),
    totals: hasT ? cols.map((c, i) => (c.total ? c.total(rows) : i === 0 ? 'الإجمالي' : '')) : undefined,
  }
}

export const sum = <T,>(rows: T[], g: (r: T) => number) => rows.reduce((t, r) => t + g(r), 0)

// ---------- مكونات صغيرة ----------
export function Kpi({ label, value, sub, neg }: { label: string; value: ReactNode; sub?: ReactNode; neg?: boolean }) {
  return (
    <div className="card kc">
      <small>{label}</small>
      <b className={neg ? 'rp-neg' : undefined}>{value}</b>
      {sub && <small className="rp-sub">{sub}</small>}
    </div>
  )
}

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="rp-sec">
      <h3 className="rp-h">{title}</h3>
      {note && <p className="mu small rp-note">{note}</p>}
      {children}
    </section>
  )
}

export function ExportBar({ onExport, disabled }: { onExport: (fmt: ExportFmt) => Promise<void> | void; disabled?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (fmt: ExportFmt) => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      await onExport(fmt)
    } catch {
      setErr('تعذّر التصدير. تأكد من الاتصال وأعد المحاولة.')
    }
    setBusy(false)
  }
  return (
    <div className="rp-actions">
      {err && <span className="rp-neg small" role="alert">{err}</span>}
      <button type="button" className="btn s o" onClick={() => void run('xlsx')} disabled={disabled || busy}>{busy ? 'جارٍ التجهيز…' : 'تصدير Excel'}</button>
      <button type="button" className="btn s o" onClick={() => void run('csv')} disabled={disabled || busy}>تصدير CSV</button>
      <button type="button" className="btn s o" onClick={() => window.print()} disabled={disabled}>طباعة</button>
    </div>
  )
}

export function State({ loading, error, onRetry, children }: { loading: boolean; error: string; onRetry: () => void; children: ReactNode }) {
  if (error) {
    return (
      <div className="card rp-state">
        <p className="alert" role="alert">{error}</p>
        <button type="button" className="btn s o" onClick={onRetry}>إعادة المحاولة</button>
      </div>
    )
  }
  return <div className={loading ? 'rp-loading' : undefined} aria-busy={loading}>{children}</div>
}

// ---------- رسوم ----------
const PALETTE = ['#f2a516', '#1f9d6a', '#d6402b', '#4a7fb5', '#8a6bb5', '#9aa5ad']
export const seriesColor = (i: number) => PALETTE[i % PALETTE.length]

const short = (s: string, n = 12) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const compact = (v: number) => {
  const a = Math.abs(v)
  const s = a >= 1000 ? Math.round(a / 100) / 10 + 'k' : String(Math.round(a))
  return v < 0 ? '-' + s : s
}

/** أعمدة زمنية (أقدم يومٍ على اليمين كما في لوحة التحكم) */
export function BarSeries({ r }: { r: SeriesPoint[] }) {
  const W = 640, H = 230, R = 12, Tp = 16, Bm = 26
  const n = r.length
  const mx = Math.max(1, ...r.map((x) => x.v))
  const slot = n ? (W - 2 * R) / n : 0
  const bw = Math.max(2, Math.min(36, slot * 0.7))
  const X = (i: number) => W - R - slot * (i + 0.5)
  const Y = (v: number) => H - Bm - (Math.max(0, v) / mx) * (H - Bm - Tp)
  const step = Math.ceil(n / 7)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="رسم أعمدة للمبيعات">
      {[0, 1, 2, 3, 4].map((k) => {
        const y = Y((mx * k) / 4)
        return (
          <g key={k}>
            <line x1={0} x2={W} y1={y} y2={y} className="gl2" strokeDasharray={k ? '4 4' : '0'} />
            <text x={2} y={y - 4}>{compact((mx * k) / 4)}</text>
          </g>
        )
      })}
      {r.map((x, i) => (
        <rect key={i} x={X(i) - bw / 2} y={Y(x.v)} width={bw} height={Math.max(0, H - Bm - Y(x.v))} rx={3} fill="#f2a516">
          <title>{x.l}: {f(x.v)} ({x.n} فاتورة)</title>
        </rect>
      ))}
      {r.map((x, i) => (i % step === 0 ? <text key={i} x={X(i)} y={H - 8} textAnchor="middle">{x.l}</text> : null))}
    </svg>
  )
}

/** أعمدة أفقية مرتبة للترتيب (الأعلى/الأقل) */
export function HBars({ rows, fmt }: { rows: { key: string; label: string; value: number; extra?: string }[]; fmt: (v: number) => string }) {
  const mx = Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)))
  if (!rows.length) return <div className="empty">لا توجد بيانات</div>
  return (
    <ol className="rp-hb">
      {rows.map((r, i) => (
        <li key={r.key}>
          <span className="rp-hb-rk">{i + 1}</span>
          <span className="rp-hb-l" title={r.label}>{r.label}</span>
          <span className="rp-hb-bar"><i style={{ width: `${(Math.abs(r.value) / mx) * 100}%`, background: r.value < 0 ? '#d6402b' : undefined }} /></span>
          <b className="rp-hb-v">{fmt(r.value)}</b>
          {r.extra && <small className="rp-hb-x mu">{r.extra}</small>}
        </li>
      ))}
    </ol>
  )
}

/** أعمدة مجمَّعة لمقارنة الفروع (تدعم القيم السالبة) */
export function GroupBars({ cats, series }: { cats: string[]; series: { name: string; color: string; values: number[] }[] }) {
  const W = 640, H = 250, R = 12, Tp = 16, Bm = 30
  const all = series.flatMap((s) => s.values)
  const mx = Math.max(1, ...all), mn = Math.min(0, ...all)
  const span = mx - mn || 1
  const Y = (v: number) => Tp + ((mx - v) / span) * (H - Bm - Tp)
  const n = cats.length
  const slot = n ? (W - 2 * R) / n : 0
  const gw = slot * 0.72
  const bw = series.length ? Math.min(34, gw / series.length) : 0
  const cx = (i: number) => W - R - slot * (i + 0.5)
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="مقارنة الفروع">
        {[0, 1, 2, 3, 4].map((k) => {
          const v = mn + (span * k) / 4
          const y = Y(v)
          return (
            <g key={k}>
              <line x1={0} x2={W} y1={y} y2={y} className="gl2" strokeDasharray="4 4" />
              <text x={2} y={y - 4}>{compact(v)}</text>
            </g>
          )
        })}
        <line x1={0} x2={W} y1={Y(0)} y2={Y(0)} className="gl2" />
        {cats.map((c, i) => (
          <g key={i}>
            {series.map((s, j) => {
              const v = s.values[i] ?? 0
              const x = cx(i) + gw / 2 - bw * (j + 1)
              const y = Math.min(Y(v), Y(0))
              return (
                <rect key={j} x={x} y={y} width={bw - 2} height={Math.max(1, Math.abs(Y(v) - Y(0)))} rx={3} fill={s.color}>
                  <title>{c} — {s.name}: {f(v)}</title>
                </rect>
              )
            })}
            <text x={cx(i)} y={H - 10} textAnchor="middle">{short(c)}</text>
          </g>
        ))}
      </svg>
      <div className="rp-leg">
        {series.map((s) => (
          <span key={s.name}><s style={{ background: s.color }} />{s.name}</span>
        ))}
      </div>
    </div>
  )
}
