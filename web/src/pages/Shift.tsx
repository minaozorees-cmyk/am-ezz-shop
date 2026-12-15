import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { useOpenShift } from '../lib/useOpenShift'
import { closeShift, openShift, shiftReport } from '../lib/shiftApi'
import type { ShiftReport } from '../lib/types'
import { f, payLabel } from '../lib/format'
import { useToast } from '../toast/ToastContext'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { Splash } from '../components/Splash'

const timeFmt = (iso: string) =>
  new Date(iso).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })

export default function Shift() {
  const { session, isOwner } = useAuth()
  const navigate = useNavigate()
  const { branchId, loading: bLoading } = useBranch()
  const userId = session?.user.id
  const { shift, loading, reload } = useOpenShift(userId)
  const toast = useToast()

  // حماية إضافية: المالك لا يستخدم هذه الصفحة أبداً
  useEffect(() => {
    if (isOwner) navigate('/shifts', { replace: true })
  }, [isOwner, navigate])

  const [opening, setOpening] = useState('')
  const [openNote, setOpenNote] = useState('')
  const [busyOpen, setBusyOpen] = useState(false)
  const [openMsg, setOpenMsg] = useState('')

  const [report, setReport] = useState<ShiftReport | null>(null)
  const [reportBusy, setReportBusy] = useState(false)

  const [closing, setClosing] = useState(false)
  const [counted, setCounted] = useState('')
  const [closeNote, setCloseNote] = useState('')
  const [closeBusy, setCloseBusy] = useState(false)
  const [closeMsg, setCloseMsg] = useState('')
  const [closedSummary, setClosedSummary] = useState<ShiftReport | null>(null)

  useEffect(() => {
    setReport(null)
  }, [shift?.id])

  if (isOwner) return null
  if (bLoading || loading) return <Splash />

  const loadReport = async (shiftId: string) => {
    setReportBusy(true)
    const res = await shiftReport(shiftId)
    setReportBusy(false)
    if (res.ok) setReport(res.report)
  }

  const submitOpen = async (e: FormEvent) => {
    e.preventDefault()
    if (busyOpen || !branchId) return
    const amount = Number(opening || 0)
    if (!(amount >= 0)) {
      setOpenMsg('أدخل رصيدًا صالحًا (صفر أو أكثر).')
      return
    }
    setBusyOpen(true)
    const res = await openShift(branchId, amount, openNote)
    setBusyOpen(false)
    if (!res.ok) {
      setOpenMsg(res.message)
      return
    }
    toast('تم فتح الوردية')
    setOpening('')
    setOpenNote('')
    setOpenMsg('')
    reload()
  }

  const openCloseModal = () => {
    if (!shift) return
    setCounted('')
    setCloseNote('')
    setCloseMsg('')
    setClosing(true)
    void loadReport(shift.id)
  }

  const submitClose = async (e: FormEvent) => {
    e.preventDefault()
    if (closeBusy || !shift) return
    const amount = Number(counted)
    if (!(amount >= 0)) {
      setCloseMsg('أدخل المبلغ المعدود (صفر أو أكثر).')
      return
    }
    setCloseBusy(true)
    const res = await closeShift(shift.id, amount, closeNote)
    setCloseBusy(false)
    if (!res.ok) {
      setCloseMsg(res.message)
      return
    }
    const final = await shiftReport(shift.id)
    setClosing(false)
    reload()
    if (final.ok) setClosedSummary(final.report)
    toast('تم إغلاق الوردية')
  }

  return (
    <div className="page">
      <PageHeader title="الوردية" />

      {!shift ? (
        <div className="card">
          <b>لا توجد وردية مفتوحة</b>
          <p className="mu">افتح وردية جديدة لتسجيل رصيد بداية الصندوق ومقارنته بالمعدود عند الإغلاق.</p>
          <form onSubmit={(e) => void submitOpen(e)} noValidate>
            <label>رصيد بداية الصندوق</label>
            <input
              type="number" min="0" step="any" inputMode="decimal" placeholder="0"
              value={opening} onChange={(e) => setOpening(e.target.value)}
            />
            <label>ملاحظة (اختياري)</label>
            <input value={openNote} onChange={(e) => setOpenNote(e.target.value)} />
            {openMsg && <p className="alert" role="alert">{openMsg}</p>}
            <button className="btn g big" type="submit" disabled={busyOpen || !branchId} style={{ marginTop: 10 }}>
              {busyOpen ? 'جارٍ الفتح…' : 'فتح الوردية'}
            </button>
            {!branchId && <p className="mu">اختر الفرع أولًا.</p>}
          </form>
        </div>
      ) : (
        <div className="card">
          <b>وردية مفتوحة منذ {timeFmt(shift.opened_at)}</b>
          <div className="kp">
            <div className="card kc"><small>رصيد بداية الصندوق</small><b>{f(Number(shift.opening_cash))}</b></div>
            {report && (
              <>
                <div className="card kc"><small>عدد الفواتير</small><b>{report.sales_count}</b></div>
                <div className="card kc"><small>صافي المبيعات</small><b>{f(report.net)}</b></div>
                <div className="card kc"><small>المتوقع نقدًا في الصندوق</small><b>{f(report.expected_cash)}</b></div>
              </>
            )}
          </div>

          <button className="btn o" onClick={() => void loadReport(shift.id)} disabled={reportBusy}>
            {reportBusy ? 'جارٍ التحديث…' : 'تحديث البيانات'}
          </button>

          {report && Object.keys(report.by_payment).length > 0 && (
            <table>
              <thead><tr><th>طريقة الدفع</th><th>عدد الفواتير</th><th>المبلغ</th></tr></thead>
              <tbody>
                {Object.entries(report.by_payment).map(([k, v]) => (
                  <tr key={k}><td>{payLabel[k] ?? k}</td><td>{v.count}</td><td>{f(v.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          )}

          <button className="btn g big" style={{ marginTop: 12 }} onClick={openCloseModal}>إغلاق الوردية</button>
        </div>
      )}

      {closing && shift && (
        <Modal onClose={() => setClosing(false)}>
          <form onSubmit={(e) => void submitClose(e)} noValidate>
            <h3>إغلاق الوردية</h3>
            {reportBusy || !report ? (
              <p className="mu">جارٍ تحميل التقرير…</p>
            ) : (
              <p className="mu">رصيد البداية {f(report.opening_cash)} + مبيعات نقدية = متوقع {f(report.expected_cash)}</p>
            )}
            <label>المبلغ المعدود فعليًا (نقدي)</label>
            <input
              type="number" min="0" step="any" inputMode="decimal" autoFocus
              value={counted} onChange={(e) => setCounted(e.target.value)}
            />
            <label>ملاحظة (اختياري)</label>
            <input value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
            {counted !== '' && report && (
              <p className={Number(counted) - report.expected_cash === 0 ? 'mu' : 'alert'}>
                الفرق: {f(Number(counted || 0) - report.expected_cash)}
              </p>
            )}
            {closeMsg && <p className="alert" role="alert">{closeMsg}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn g" type="submit" disabled={closeBusy || !report}>
                {closeBusy ? 'جارٍ الإغلاق…' : 'تأكيد الإغلاق'}
              </button>
              <button className="btn o" type="button" onClick={() => setClosing(false)}>إلغاء</button>
            </div>
          </form>
        </Modal>
      )}

      {closedSummary && (
        <Modal onClose={() => setClosedSummary(null)}>
          <h3>تم إغلاق الوردية</h3>
          <div className="sm"><span>المتوقع</span><span>{f(closedSummary.expected_cash)}</span></div>
          <div className="sm"><span>المعدود</span><span>{f(closedSummary.counted_cash ?? 0)}</span></div>
          <div className="tot"><span>الفرق</span><span>{f(closedSummary.diff ?? 0)}</span></div>
          <button className="btn g big" style={{ marginTop: 12 }} onClick={() => setClosedSummary(null)}>تم</button>
        </Modal>
      )}
    </div>
  )
}
