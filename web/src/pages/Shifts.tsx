import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import { closeShift, listShifts, openShift, shiftReport } from '../lib/shiftApi'
import type { Shift, ShiftReport } from '../lib/types'
import { f, payLabel, periodRange, type Period } from '../lib/format'
import { useToast } from '../toast/ToastContext'
import { PageHeader } from '../components/PageHeader'
import { PeriodTabs } from '../components/PeriodTabs'
import { Modal } from '../components/Modal'
import { Splash } from '../components/Splash'
import { Icon } from '../lib/icons'
import { useOpenShift } from '../lib/useOpenShift'

type NameRow = { user_id: string; display_name: string | null }

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
}

export default function Shifts() {
  const { membership, session } = useAuth()
  const orgId = membership?.org_id
  const userId = session?.user.id
  const { branches, activeBranches, branchId, loading: bLoading, reloadLock } = useBranch()
  const toast = useToast()
  // وردية المالك المفتوحة حاليًا (قد تكون خارج الفترة المعروضة في الجدول)
  const { shift: myShift, reload: reloadMyShift } = useOpenShift(userId)

  const [period, setPeriod] = useState<Period>('week')
  const [rows, setRows] = useState<Shift[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // تقرير الوردية (عرض فقط، يُستخدم أيضاً لعرض ملخص بعد الإغلاق)
  const [reportShift, setReportShift] = useState<Shift | null>(null)
  const [report, setReport] = useState<ShiftReport | null>(null)
  const [reportMsg, setReportMsg] = useState('')

  // فتح وردية جديدة (للمالك)
  const [opening, setOpening] = useState(false)
  const [openBranch, setOpenBranch] = useState('')
  const [openCash, setOpenCash] = useState('')
  const [openNote, setOpenNote] = useState('')
  const [openBusy, setOpenBusy] = useState(false)
  const [openMsg, setOpenMsg] = useState('')

  // إغلاق وردية مفتوحة من داخل الجدول
  const [closingRow, setClosingRow] = useState<Shift | null>(null)
  const [closeReport, setCloseReport] = useState<ShiftReport | null>(null)
  const [closeReportBusy, setCloseReportBusy] = useState(false)
  const [counted, setCounted] = useState('')
  const [closeNote, setCloseNote] = useState('')
  const [closeBusy, setCloseBusy] = useState(false)
  const [closeMsg, setCloseMsg] = useState('')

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
  const nameOf = (uid: string) => (uid === userId ? membership?.display_name || 'المالك' : names.get(uid) ?? '—')

  const viewReport = async (s: Shift) => {
    setReportShift(s)
    setReport(null)
    setReportMsg('')
    const res = await shiftReport(s.id)
    if (res.ok) setReport(res.report)
    else setReportMsg(res.message)
  }

  // ---------- فتح وردية ----------
  const openOpenForm = () => {
    setOpenBranch(branchId ?? activeBranches[0]?.id ?? '')
    setOpenCash('')
    setOpenNote('')
    setOpenMsg('')
    setOpening(true)
  }

  const submitOpen = async (e: FormEvent) => {
    e.preventDefault()
    if (openBusy) return
    if (!openBranch) {
      setOpenMsg('اختر الفرع.')
      return
    }
    const amount = Number(openCash || 0)
    if (!(amount >= 0)) {
      setOpenMsg('أدخل رصيدًا صالحًا (صفر أو أكثر).')
      return
    }
    setOpenBusy(true)
    const res = await openShift(openBranch, amount, openNote)
    setOpenBusy(false)
    if (!res.ok) {
      setOpenMsg(res.message)
      return
    }
    toast('تم فتح الوردية')
    setOpening(false)
    reloadMyShift()
    reloadLock()
    void load()
  }

  // ---------- إغلاق وردية من الجدول ----------
  const openCloseFor = (row: Shift) => {
    setClosingRow(row)
    setCloseReport(null)
    setCounted('')
    setCloseNote('')
    setCloseMsg('')
    setCloseReportBusy(true)
    void shiftReport(row.id).then((res) => {
      setCloseReportBusy(false)
      if (res.ok) setCloseReport(res.report)
      else setCloseMsg(res.message)
    })
  }

  const submitClose = async (e: FormEvent) => {
    e.preventDefault()
    if (closeBusy || !closingRow) return
    const amount = Number(counted)
    if (!(amount >= 0)) {
      setCloseMsg('أدخل المبلغ المعدود (صفر أو أكثر).')
      return
    }
    setCloseBusy(true)
    const res = await closeShift(closingRow.id, amount, closeNote)
    setCloseBusy(false)
    if (!res.ok) {
      setCloseMsg(res.message)
      return
    }
    const row = closingRow
    setClosingRow(null)
    toast('تم إغلاق الوردية')
    reloadMyShift()
    reloadLock()
    void load()
    void viewReport(row)
  }

  if (bLoading) return <Splash />

  return (
    <div className="page">
      <PageHeader
        title="الورديات"
        action={myShift
          ? <button className="btn d" onClick={() => openCloseFor(myShift)}>إغلاق ورديتي</button>
          : <button className="btn g" onClick={openOpenForm}>فتح وردية جديدة</button>}
      />
      {myShift && (
        <div className="card" role="status" style={{ padding: '12px 14px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: 180 }}>
            وردية مفتوحة على <b>{branchNames.get(myShift.branch_id) ?? '—'}</b> منذ {fmtDate(myShift.opened_at)}
          </span>
          <button className="btn d" onClick={() => openCloseFor(myShift)}>
            <Icon name="lock" /> إغلاق الوردية
          </button>
        </div>
      )}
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
                      <td>{nameOf(r.seller_user_id)}</td>
                      <td>{branchNames.get(r.branch_id) ?? '—'}</td>
                      <td>{fmtDate(r.opened_at)}</td>
                      <td>{r.closed_at ? fmtDate(r.closed_at) : <span className="bd">مفتوحة</span>}</td>
                      <td>{f(Number(r.opening_cash))}</td>
                      <td>{r.expected_cash !== null ? f(Number(r.expected_cash)) : '—'}</td>
                      <td>{r.counted_cash !== null ? f(Number(r.counted_cash)) : '—'}</td>
                      <td>{diff !== null ? f(diff) : '—'}</td>
                      <td>
                        <button className="btn btn-sm btn-ghost" onClick={() => void viewReport(r)}>التقرير</button>
                        {!r.closed_at && (
                          <button className="btn s d" onClick={() => openCloseFor(r)} aria-label="إغلاق الوردية">
                            <Icon name="lock" /> إغلاق
                          </button>
                        )}
                      </td>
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

      {opening && (
        <Modal onClose={() => setOpening(false)}>
          <form onSubmit={(e) => void submitOpen(e)} noValidate>
            <h3>فتح وردية جديدة</h3>
            <label>الفرع</label>
            <select value={openBranch} onChange={(e) => setOpenBranch(e.target.value)}>
              {activeBranches.length === 0 && <option value="">لا توجد فروع نشطة</option>}
              {activeBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <label>رصيد بداية الصندوق</label>
            <input
              type="number" min="0" step="any" inputMode="decimal" placeholder="0"
              value={openCash} onChange={(e) => setOpenCash(e.target.value)}
            />
            <label>ملاحظة (اختياري)</label>
            <input value={openNote} onChange={(e) => setOpenNote(e.target.value)} />
            {openMsg && <p className="alert" role="alert">{openMsg}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn g" type="submit" disabled={openBusy || !activeBranches.length}>
                {openBusy ? 'جارٍ الفتح…' : 'فتح الوردية'}
              </button>
              <button className="btn o" type="button" onClick={() => setOpening(false)}>إلغاء</button>
            </div>
          </form>
        </Modal>
      )}

      {closingRow && (
        <Modal onClose={() => setClosingRow(null)}>
          <form onSubmit={(e) => void submitClose(e)} noValidate>
            <h3>إغلاق وردية — {nameOf(closingRow.seller_user_id)}</h3>
            {closeReportBusy || !closeReport ? (
              <p className="mu">جارٍ تحميل التقرير…</p>
            ) : (
              <p className="mu">رصيد البداية {f(closeReport.opening_cash)} + مبيعات نقدية = متوقع {f(closeReport.expected_cash)}</p>
            )}
            <label>المبلغ المعدود فعليًا (نقدي)</label>
            <input
              type="number" min="0" step="any" inputMode="decimal" autoFocus
              value={counted} onChange={(e) => setCounted(e.target.value)}
            />
            <label>ملاحظة (اختياري)</label>
            <input value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
            {counted !== '' && closeReport && (
              <p className={Number(counted) - closeReport.expected_cash === 0 ? 'mu' : 'alert'}>
                الفرق: {f(Number(counted || 0) - closeReport.expected_cash)}
              </p>
            )}
            {closeMsg && <p className="alert" role="alert">{closeMsg}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn g" type="submit" disabled={closeBusy || !closeReport}>
                {closeBusy ? 'جارٍ الإغلاق…' : 'تأكيد الإغلاق'}
              </button>
              <button className="btn o" type="button" onClick={() => setClosingRow(null)}>إلغاء</button>
            </div>
          </form>
        </Modal>
      )}

      {reportShift && (
        <Modal onClose={() => setReportShift(null)}>
          <h3>تقرير الوردية — {nameOf(reportShift.seller_user_id)}</h3>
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
