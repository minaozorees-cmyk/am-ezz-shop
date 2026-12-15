import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import { f, payLabel, startOfToday } from '../lib/format'
import { PageHeader } from '../components/PageHeader'
import { Splash } from '../components/Splash'
import { voidSale } from '../lib/voidSale'
import { useToast } from '../toast/ToastContext'

type SaleRow = {
  id: string
  seq_no: number
  sold_at: string
  total: number
  discount: number
  payment: string
  status: string
}

// فواتير اليوم: البائع يرى فواتيره، والمدير فواتير فرعه (حسب RLS).
export default function MyInvoices() {
  const { session, isOwner, membership } = useAuth()
  const toast = useToast()
  const { branchId, loading: bLoading } = useBranch()
  const [rows, setRows] = useState<SaleRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!branchId || !session) return
    setLoading(true)
    const { data, error: qErr } = await supabase
      .from('sales')
      .select('id, seq_no, sold_at, total, discount, payment, status')
      .eq('branch_id', branchId)
      .gte('sold_at', new Date(startOfToday()).toISOString())
      .order('seq_no', { ascending: false })
      .limit(200)
    if (qErr) setError('تعذّر تحميل الفواتير. تأكد من الاتصال ثم أعد المحاولة.')
    else {
      setError(null)
      setRows((data ?? []) as SaleRow[])
    }
    setLoading(false)
  }, [branchId, session])

  useEffect(() => {
    void load()
  }, [load])

  const cancel = async (r: SaleRow) => {
    const result = await voidSale(r.id, r.seq_no)
    if (!result) return
    toast(result)
    void load()
  }

  if (bLoading || loading) return <Splash />
  if (!branchId)
    return (
      <div className="page">
        <PageHeader title="فواتير اليوم" />
        <p className="muted">{isOwner ? 'اختر فرعًا من الأعلى لعرض فواتيره.' : 'لا يوجد فرع مرتبط بحسابك.'}</p>
      </div>
    )

  const active = rows.filter((r) => r.status === 'active')
  const sum = active.reduce((a, r) => a + Number(r.total), 0)

  return (
    <div className="page">
      <PageHeader
        title="فواتير اليوم"
        action={<button className="btn btn-sm btn-ghost" onClick={() => void load()}>تحديث</button>}
      />
      {error ? (
        <div className="center-box">
          <p className="alert" role="alert">{error}</p>
        </div>
      ) : (
        <>
          <p className="muted small">{active.length} فاتورة · الإجمالي {f(sum)}</p>
          {rows.length === 0 ? (
            <p className="muted">لا توجد فواتير اليوم.</p>
          ) : (
            <ul className="list">
              {rows.map((r) => (
                <li key={r.id} className="item">
                  <div>
                    <p className="title" style={r.status === 'void' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>فاتورة #{r.seq_no}</p>
                    <p className="muted small">
                      {new Date(r.sold_at).toLocaleTimeString('ar-EG', { timeStyle: 'short' })} · {payLabel[r.payment] ?? r.payment}
                      {Number(r.discount) > 0 ? ` · خصم ${f(Number(r.discount))}` : ''}
                    </p>
                  </div>
                  <div className="inv-end">
                    <b>{f(Number(r.total))}</b>
                    {r.status !== 'active' && <span className="pill off">ملغاة</span>}
                    {membership?.role === 'manager' && r.status === 'active' && (
                      <button className="btn btn-sm btn-ghost" onClick={() => void cancel(r)}>إلغاء</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
