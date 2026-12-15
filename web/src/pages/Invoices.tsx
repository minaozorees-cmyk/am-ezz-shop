import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/fetchAll'
import { voidSale } from '../lib/voidSale'
import { f, payLabel, periodRange, type Period } from '../lib/format'
import { useToast } from '../toast/ToastContext'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { PendingBar } from '../components/PendingBar'
import { PeriodTabs } from '../components/PeriodTabs'

type Sale = { id: string; branch_id: string; seq_no: number; sold_at: string; seller_name: string; total: number; payment: string; status: string }
type Item = { id: string; name_snapshot: string; qty: number; price_snapshot: number }

const struck = (s: Sale) => (s.status === 'void' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined)

export default function Invoices() {
  const { membership, session } = useAuth()
  const { branches, branchId } = useBranch()
  const toast = useToast()
  const [period, setPeriod] = useState<Period>('today')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Sale[]>([])
  const [shown, setShown] = useState(100)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Sale | null>(null)
  const [items, setItems] = useState<Item[] | null>(null)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)

  const load = useCallback(async () => {
    const n = ++seq.current
    setLoading(true)
    setShown(100)
    const [a, b] = periodRange(period, '', '')
    try {
      const data = await fetchAll<Sale>((from, to) => {
        let query = supabase.from('sales')
          .select('id, branch_id, seq_no, sold_at, seller_name, total, payment, status')
          .eq('org_id', membership!.org_id)
          .gte('sold_at', new Date(a).toISOString())
          .lt('sold_at', new Date(b).toISOString())
        if (branchId) query = query.eq('branch_id', branchId)
        return query.order('sold_at', { ascending: false }).order('id').range(from, to)
      })
      if (n !== seq.current) return
      setRows(data)
      setError('')
    } catch {
      if (n === seq.current) setError('تعذّر تحميل الفواتير.')
    }
    if (n === seq.current) setLoading(false)
  }, [membership, branchId, period])

  useEffect(() => { void load() }, [load])

  const detailId = open?.id
  useEffect(() => {
    if (!detailId) return
    let off = false
    setItems(null)
    supabase.from('sale_items').select('id, name_snapshot, qty, price_snapshot').eq('sale_id', detailId)
      .then(({ data, error }) => {
        if (off) return
        if (error) toast('تعذّر تحميل تفاصيل الفاتورة')
        setItems((data ?? []) as Item[])
      })
    return () => { off = true }
  }, [detailId, toast])

  const cancel = async (s: Sale) => {
    if (busy) return
    setBusy(true)
    const result = await voidSale(s.id, s.seq_no)
    setBusy(false)
    if (!result) return
    toast(result)
    setOpen(null)
    void load()
  }

  const s = q.trim().replace('#', '').toLowerCase()
  const list = s ? rows.filter((r) => String(r.seq_no) === s || (r.seller_name ?? '').toLowerCase().includes(s)) : rows
  const active = list.filter((r) => r.status === 'active')
  const names = new Map(branches.map((b) => [b.id, b.name]))

  return (
    <div className="page">
      <PageHeader title="الفواتير" action={<button className="btn o" onClick={() => void load()}>تحديث</button>} />
      {session && <PendingBar userId={session.user.id} open />}
      <PeriodTabs value={period} onChange={setPeriod} />
      <input placeholder="رقم الفاتورة أو اسم البائع" value={q} onChange={(e) => setQ(e.target.value)} />
      {error ? <p className="alert" role="alert">{error}</p> : loading ? <p className="mu">جارٍ التحميل…</p> : (
        <>
          <p className="mu small">{active.length} فاتورة سارية · {f(active.reduce((t, r) => t + Number(r.total), 0))}</p>
          {!list.length && <p className="mu">لا توجد فواتير.</p>}
          <ul className="list">
            {list.slice(0, shown).map((r) => (
              <li key={r.id} className="item">
                <div>
                  <p className="title" style={struck(r)}>#{r.seq_no} · {f(Number(r.total))}</p>
                  <p className="muted small">
                    {new Date(r.sold_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })} · {r.seller_name || 'المالك'} · {payLabel[r.payment] ?? r.payment} · {names.get(r.branch_id)}
                  </p>
                </div>
                <div className="inv-end">
                  {r.status === 'void' && <span className="pill off">ملغاة</span>}
                  <button className="btn btn-sm btn-ghost" onClick={() => setOpen(r)}>عرض التفاصيل</button>
                </div>
              </li>
            ))}
          </ul>
          {list.length > shown && <button className="btn o" onClick={() => setShown(shown + 100)}>عرض المزيد</button>}
        </>
      )}
      {open && (
        <Modal onClose={() => setOpen(null)}>
          <h3>فاتورة #{open.seq_no} {open.status === 'void' && <span className="pill off">ملغاة</span>}</h3>
          {!items ? <p className="mu">جارٍ التحميل…</p> : (
            <table>
              <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th></tr></thead>
              <tbody>
                {items.map((i) => <tr key={i.id}><td>{i.name_snapshot}</td><td>{i.qty}</td><td>{f(Number(i.price_snapshot))}</td></tr>)}
              </tbody>
            </table>
          )}
          <p><b>الإجمالي: {f(Number(open.total))}</b></p>
          <div style={{ display: 'flex', gap: 8 }}>
            {open.status === 'active' && <button className="btn d" disabled={busy} onClick={() => void cancel(open)}>إلغاء الفاتورة</button>}
            <button className="btn o" onClick={() => setOpen(null)}>إغلاق</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
