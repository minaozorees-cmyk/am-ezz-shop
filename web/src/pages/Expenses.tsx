import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/fetchAll'
import { f, periodRange, type Period } from '../lib/format'
import { useToast } from '../toast/ToastContext'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { PeriodTabs } from '../components/PeriodTabs'

const CATS = ['إيجار', 'كهرباء', 'مياه', 'غاز', 'مرتبات', 'صيانة', 'نقل']
const OTHER = 'أخرى'
const COLS = 'id, branch_id, category, amount, note, spent_at'

type Row = { id: string; branch_id: string; category: string; amount: number; note: string | null; spent_at: string }
type Form = { id?: string; cat: string; other: string; amount: string; note: string; branch: string; date: string; original?: string }

// تاريخ محلي بصيغة YYYY-MM-DD
const day = (d: Date) => d.toLocaleDateString('en-CA')

export default function Expenses() {
  const { membership, session } = useAuth()
  const { branches, activeBranches, branchId } = useBranch()
  const toast = useToast()
  const [period, setPeriod] = useState<Period>('month')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const seq = useRef(0)

  const load = useCallback(async () => {
    const n = ++seq.current
    setLoading(true)
    const [a, b] = periodRange(period, '', '')
    try {
      const data = await fetchAll<Row>((from, to) => {
        let query = supabase.from('expenses').select(COLS)
          .eq('org_id', membership!.org_id)
          .gte('spent_at', new Date(a).toISOString())
          .lt('spent_at', new Date(b).toISOString())
        if (branchId) query = query.eq('branch_id', branchId)
        return query.order('spent_at', { ascending: false }).order('id').range(from, to)
      })
      if (n !== seq.current) return
      setRows(data)
      setError('')
    } catch {
      if (n === seq.current) setError('تعذّر تحميل المصروفات.')
    }
    if (n === seq.current) setLoading(false)
  }, [membership, branchId, period])

  useEffect(() => { void load() }, [load])

  const s = q.trim().toLowerCase()
  const list = s ? rows.filter((r) => `${r.category} ${r.note ?? ''}`.toLowerCase().includes(s)) : rows
  const total = list.reduce((t, r) => t + Number(r.amount), 0)
  const set = (p: Partial<Form>) => setForm((v) => (v ? { ...v, ...p } : v))

  const open = (r?: Row) => {
    setMsg('')
    const known = r && CATS.includes(r.category)
    setForm({
      id: r?.id,
      cat: r ? (known ? r.category : OTHER) : CATS[0],
      other: r && !known && r.category !== OTHER ? r.category : '',
      amount: r ? String(r.amount) : '',
      note: r?.note ?? '',
      branch: r?.branch_id ?? branchId ?? activeBranches[0]?.id ?? '',
      date: day(r ? new Date(r.spent_at) : new Date()),
      original: r?.spent_at,
    })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!form || busy) return
    const amount = Number(form.amount)
    if (!(amount > 0)) return setMsg('اكتب مبلغًا أكبر من صفر.')
    if (!form.branch || !form.date) return setMsg('اختر الفرع والتاريخ.')
    // نحافظ على الوقت الأصلي لو التاريخ لم يتغير
    let spent = form.original
    if (!spent || day(new Date(spent)) !== form.date) {
      spent = (form.date === day(new Date()) ? new Date() : new Date(form.date + 'T12:00')).toISOString()
    }
    const values = {
      category: form.cat === OTHER ? form.other.trim() || OTHER : form.cat,
      amount, note: form.note.trim(), branch_id: form.branch, spent_at: spent,
    }
    setBusy(true)
    const res = form.id
      ? await supabase.from('expenses').update(values).eq('id', form.id).select('id')
      : await supabase.from('expenses').insert({ ...values, org_id: membership!.org_id, created_by: session!.user.id }).select('id')
    setBusy(false)
    if (res.error || !res.data?.length) return setMsg('تعذّر الحفظ. تأكد من الاتصال والصلاحية.')
    setForm(null)
    toast('تم حفظ المصروف')
    void load()
  }

  const remove = async (r: Row) => {
    if (!window.confirm(`حذف مصروف ${r.category} بمبلغ ${f(Number(r.amount))}؟`)) return
    const { data, error } = await supabase.from('expenses').delete().eq('id', r.id).select('id')
    toast(error || !data?.length ? 'تعذّر الحذف' : 'تم الحذف')
    void load()
  }

  const names = new Map(branches.map((b) => [b.id, b.name]))

  return (
    <div className="page">
      <PageHeader title="المصروفات" action={<button className="btn g" onClick={() => open()}>مصروف جديد</button>} />
      <PeriodTabs value={period} onChange={setPeriod} />
      <input placeholder="بحث في التصنيف أو الملاحظة" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card tw">
        <b>الإجمالي: {loading || error ? '…' : f(total)}</b>
        <table>
          <thead><tr><th>التصنيف</th><th>المبلغ</th><th>ملاحظة</th><th>التاريخ</th><th>الفرع</th><th></th></tr></thead>
          <tbody>
            {!loading && !error && list.map((r) => (
              <tr key={r.id}>
                <td>{r.category}</td>
                <td>{f(Number(r.amount))}</td>
                <td>{r.note || '—'}</td>
                <td>{new Date(r.spent_at).toLocaleDateString('ar-EG')}</td>
                <td>{names.get(r.branch_id) ?? '—'}</td>
                <td>
                  <button className="btn btn-sm btn-ghost" onClick={() => open(r)}>تعديل</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => void remove(r)}>حذف</button>
                </td>
              </tr>
            ))}
            {(loading || (!error && !list.length)) && (
              <tr><td colSpan={6} className="empty">{loading ? 'جارٍ التحميل…' : 'لا توجد مصروفات'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {form && (
        <Modal onClose={() => setForm(null)}>
          <form onSubmit={submit} noValidate>
            <h3>{form.id ? 'تعديل مصروف' : 'مصروف جديد'}</h3>
            <label>التصنيف</label>
            <select value={form.cat} onChange={(e) => set({ cat: e.target.value })}>
              {[...CATS, OTHER].map((c) => <option key={c}>{c}</option>)}
            </select>
            {form.cat === OTHER && <input placeholder="اكتب التصنيف" value={form.other} onChange={(e) => set({ other: e.target.value })} />}
            <label>المبلغ</label>
            <input type="number" min="0" step="any" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
            <label>ملاحظة</label>
            <input value={form.note} onChange={(e) => set({ note: e.target.value })} />
            <label>الفرع</label>
            <select value={form.branch} onChange={(e) => set({ branch: e.target.value })}>
              {activeBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <label>التاريخ</label>
            <input type="date" max={day(new Date())} value={form.date} onChange={(e) => set({ date: e.target.value })} />
            {msg && <p className="alert" role="alert">{msg}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="btn g" type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
              <button className="btn o" type="button" onClick={() => setForm(null)}>إلغاء</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
