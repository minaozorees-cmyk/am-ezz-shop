import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import { listShifts, shiftReport } from '../lib/shiftApi'
import type { Shift, ShiftReport } from '../lib/types'
import { f, payLabel, periodRange, type Period } from '../lib/format'
import { PageHeader } from '../components/PageHeader'
import { PeriodTabs } from '../components/PeriodTabs'
import { Modal } from '../components/Modal'
import { Splash } from '../components/Splash'

type NameRow = { user_id: string; display_name: string | null }

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
}

export default function Shifts() {
  const { membership } = useAuth()
  const orgId = membership?.org_id
  const { branches, branchId, loading: bLoading } = useBranch()
  const [period, setPeriod] = useState<Period>('week')
  const [rows, setRows] = useState<Shift[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reportShift, setReportShift] = useState<Shift | null>(null)
  const [report, setReport] = useState<ShiftReport | null>(null)
  const [reportMsg, setReportMsg] = useState('')

  const load = useCallback(async () => {
    if (bLoading || !orgId) return
    setLoading(true)
    const picked = branches.filter((b) => !branchId || b.id === branchId)
    const [a, b] = periodRange(period, '', '')
    const [shiftsRes, namesRes] = await Promise.all([
      listShifts(picked.map((x) => x.id), a, b),
      supabase.from('memberships').select('user_id, display_name').eq('org_id', orgId).in('role', ['seller', 'manager']),
    ])
    if (!shiftsRes.ok) {
      setError(shiftsRes.message)
    } else {
      setError('')
      setRows(shiftsRes.shifts)
      setNames(new Map(((namesRes.data ?? []) as NameRow[]).map((n) => [n.user_id, n.display_name || 'بائع'])))
    }
    setLoading(false)
  }, [orgId, branches, branchId, period, bLoading])

  useEffect(() => { void load() }, [load])

  const branchNames = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const openCount = rows.filter((r) => !r.closed_at).length
  const diffTotal = rows.reduce((t, r) => t + (r.closed_at ? Number(r.counted_cash ?? 0) - Number(r.expected_cash ?? 0) : 0), 0)

  const viewReport = async (s: Shift) => {
    setReportShift(s)
    setReport(null)
    setReportMsg('')
    const res = await shiftReport(s.id)
    if (res.ok) setReport(res.report)
    else setReportMsg(res.message)
  }

  if (bLoading) return <Splash />

  return (
    <div className="page">
      <PageHeader title="الورديات" />
      <PeriodTabs value={period} onChange={setPeriod} />
      {error ? (
        <p className="alert" role="alert">{error}</p>
      ) : (
        <>
          <div className="kp">
            <div className="card kc"><small>عدد الورديات</small><b>{rows.length}</b></div>
            <div className="card kc"><small>ورديات مفتوحة الآن</small><b>{openCount}</b></div>
            <div className="card kc"><small>إجمالي الفرق (المغلقة)</small><b>{f(diffTotal)}</b></div>
          </div>
          <div className="card tw">
            <table>
              <thead>
                <tr>
                  <th>البائع</th><th>الفرع</th><th>الفتح</th><th>الإغلاق</th>
                  <th>البداية</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th><th></th>
                </tr>
              </thead>
              <tbody>
                {!loading && rows.map((r) => {
                  const diff = r.closed_at ? Number(r.counted_cash ?? 0) - Number(r.expected_cash ?? 0) : null
                  return (
                    <tr key={r.id}>
                      <td>{names.get(r.seller_user_id) ?? '—'}</td>
                      <td>{branchNames.get(r.branch_id) ?? '—'}</td>
                      <td>{fmtDate(r.opened_at)}</td>
                      <td>{r.closed_at ? fmtDate(r.closed_at) : <span className="bd">مفتوحة</span>}</td>
                      <td>{f(Number(r.opening_cash))}</td>
                      <td>{r.expected_cash !== null ? f(Number(r.expected_cash)) : '—'}</td>
                      <td>{r.counted_cash !== null ? f(Number(r.counted_cash)) : '—'}</td>
                      <td>{diff !== null ? f(diff) : '—'}</td>
                      <td><button className="btn btn-sm btn-ghost" onClick={() => void viewReport(r)}>التقرير</button></td>
                    </tr>
                  )
                })}
                {(loading || (!error && !rows.length)) && (
                  <tr><td colSpan={9} className="empty">{loading ? 'جارٍ التحميل…' : 'لا توجد ورديات في هذه الفترة'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {reportShift && (
        <Modal onClose={() => setReportShift(null)}>
          <h3>تقرير الوردية — {names.get(reportShift.seller_user_id) ?? '—'}</h3>
          {reportMsg ? (
            <p className="alert" role="alert">{reportMsg}</p>
          ) : !report ? (
            <p className="mu">جارٍ التحميل…</p>
          ) : (
            <>
              <div className="sm"><span>عدد الفواتير</span><span>{report.sales_count}</span></div>
              <div className="sm"><span>صافي المبيعات</span><span>{f(report.net)}</span></div>
              <div className="sm"><span>الخصومات</span><span>{f(report.discount)}</span></div>
              {Object.entries(report.by_payment).map(([k, v]) => (
                <div className="sm" key={k}><span>{payLabel[k] ?? k}</span><span>{f(v.amount)} ({v.count})</span></div>
              ))}
              <hr />
              <div className="sm"><span>رصيد البداية</span><span>{f(report.opening_cash)}</span></div>
              <div className="sm"><span>المتوقع نقدًا</span><span>{f(report.expected_cash)}</span></div>
              {report.closed_at && (
                <>
                  <div className="sm"><span>المعدود فعليًا</span><span>{f(report.counted_cash ?? 0)}</span></div>
                  <div className="tot"><span>الفرق</span><span>{f(report.diff ?? 0)}</span></div>
                </>
              )}
            </>
          )}
          <button className="btn o big" style={{ marginTop: 12 }} onClick={() => setReportShift(null)}>إغلاق</button>
        </Modal>
      )}
    </div>
  )
}
