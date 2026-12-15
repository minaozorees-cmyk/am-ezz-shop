import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import { f, periodRange } from '../lib/format'
import type { Period } from '../lib/format'
import { Modal } from '../components/Modal'
import { Splash } from '../components/Splash'

type Kind = 'ingredient' | 'product'
type Item = { id: string; kind: Kind; name: string; unit: string; selectable: boolean }
type Purchase = {
  id: string; branch_id: string; kind: Kind; name_snapshot: string; qty: number
  total_cost: number; supplier: string | null; purchased_at: string
}
type Stock = { branch_id: string; kind: Kind; ingredient_id: string | null; product_id: string | null; qty: number; avg_cost: number }
type Level = { qty: number; avg: number }
type Form = { id: string; branch: string; kind: Kind; item: string; qty: string; total: string; supplier: string }

const PERIODS: [Period, string][] = [['today', 'اليوم'], ['week', '7 أيام'], ['month', 'الشهر'], ['all', 'الكل']]
const KIND: Record<Kind, string> = { ingredient: 'مكوّن', product: 'منتج' }
const LIMIT = 500
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d
// المتوسط بأربع خانات حتى يظهر كما تحسبه قاعدة البيانات
const money = (n: number) => round(n, 4).toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' ج.م'
const when = (s: string) => new Date(s).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })

async function readLevel(branch: string, kind: Kind, item: string): Promise<Level> {
  const { data, error } = await supabase
    .from('branch_stock')
    .select('qty, avg_cost')
    .eq('branch_id', branch)
    .eq('kind', kind)
    .eq(kind === 'ingredient' ? 'ingredient_id' : 'product_id', item)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return { qty: Number(data?.qty ?? 0), avg: Number(data?.avg_cost ?? 0) }
}

export default function Purchases() {
  const { membership } = useAuth()
  const { branches, activeBranches, branchId, loading: bLoading } = useBranch()
  const orgId = membership?.org_id

  const [period, setPeriod] = useState<Period>('month')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [rows, setRows] = useState<Purchase[] | null>(null)
  const [stock, setStock] = useState<Stock[]>([])
  const [error, setError] = useState<string | null>(null)

  const [form, setForm] = useState<Form | null>(null)
  const [before, setBefore] = useState<Level | null>(null)
  const [done, setDone] = useState<{ name: string; level: Level | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const branchKey = branchId ?? branches.map((b) => b.id).join(',')

  const load = useCallback(async () => {
    if (!orgId || bLoading) return
    const ids = branchKey ? branchKey.split(',') : []
    const [from, to] = periodRange(period, '', '')
    const [g, p, pu, s] = await Promise.all([
      supabase.from('ingredients').select('id, name, unit, is_active').eq('org_id', orgId).order('name'),
      supabase.from('products').select('id, name, is_active, track_stock').eq('org_id', orgId).order('name'),
      supabase
        .from('purchases')
        .select('id, branch_id, kind, name_snapshot, qty, total_cost, supplier, purchased_at')
        .in('branch_id', ids)
        .gte('purchased_at', new Date(from).toISOString())
        .lt('purchased_at', new Date(to).toISOString())
        .order('purchased_at', { ascending: false })
        .limit(LIMIT),
      supabase.from('branch_stock').select('branch_id, kind, ingredient_id, product_id, qty, avg_cost').in('branch_id', ids),
    ])
    const failed = [g, p, pu, s].find((x) => x.error)
    if (failed?.error) return setError('تعذّر تحميل المشتريات: ' + failed.error.message)
    setItems([
      ...(g.data ?? []).map((x): Item => ({ id: x.id, kind: 'ingredient', name: x.name, unit: x.unit, selectable: x.is_active })),
      ...(p.data ?? []).map((x): Item => ({ id: x.id, kind: 'product', name: x.name, unit: 'قطعة', selectable: x.is_active && x.track_stock })),
    ])
    setRows((pu.data ?? []) as Purchase[])
    setStock((s.data ?? []) as Stock[])
    setError(null)
  }, [orgId, bLoading, branchKey, period])

  useEffect(() => void load(), [load])

  // المتوسط الحالي للعنصر المختار قبل التوريد
  const fBranch = form?.branch
  const fKind = form?.kind
  const fItem = form?.item
  useEffect(() => {
    setBefore(null)
    if (!fBranch || !fKind || !fItem) return
    let cancelled = false
    readLevel(fBranch, fKind, fItem)
      .then((l) => { if (!cancelled) setBefore(l) })
      .catch((e: Error) => { if (!cancelled) setMsg('تعذّرت قراءة المتوسط: ' + e.message) })
    return () => { cancelled = true }
  }, [fBranch, fKind, fItem])

  const close = useCallback(() => {
    setForm(null)
    setDone(null)
    setMsg(null)
  }, [])

  const open = () => {
    setDone(null)
    setMsg(null)
    // id واحد للنموذج كله: إعادة المحاولة لا تكرر التوريد
    setForm({ id: crypto.randomUUID(), branch: branchId ?? activeBranches[0]?.id ?? '', kind: 'ingredient', item: '', qty: '', total: '', supplier: '' })
  }
  const set = (patch: Partial<Form>) => setForm((x) => (x ? { ...x, ...patch } : x))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!form || busy) return
    const qty = Number(form.qty)
    const total = Number(form.total)
    if (!form.branch || !form.item) return setMsg('اختر الفرع والعنصر.')
    if (!(qty > 0)) return setMsg('أدخل كمية أكبر من صفر.')
    if (form.total.trim() === '' || !(total >= 0)) return setMsg('أدخل التكلفة الإجمالية.')
    setBusy(true)
    setMsg(null)
    const name = items.find((i) => i.id === form.item)?.name ?? ''
    try {
      // هل وصلت محاولة سابقة بنفس المعرّف رغم فشل الرد؟
      const prior = await supabase.from('purchases').select('id, name_snapshot, qty, total_cost').eq('id', form.id).maybeSingle()
      if (prior.error) throw new Error(prior.error.message)
      if (prior.data) {
        setMsg(`هذا التوريد مسجل بالفعل: ${prior.data.name_snapshot}، الكمية ${prior.data.qty}، التكلفة ${f(Number(prior.data.total_cost))}. أغلق النافذة لبدء توريد جديد.`)
        return
      }
      const { error: err } = await supabase.rpc('add_purchase', {
        p: {
          id: form.id, branch_id: form.branch, kind: form.kind, item_id: form.item,
          qty, total_cost: total, supplier: form.supplier.trim() || null,
        },
      })
      if (err) throw new Error(err.message)
      const level = await readLevel(form.branch, form.kind, form.item).catch(() => null)
      setDone({ name, level })
    } catch (err) {
      setMsg('لم يتأكد التوريد: ' + (err instanceof Error ? err.message : '') + ' — يمكنك إعادة المحاولة.')
    } finally {
      setBusy(false)
      void load()
    }
  }

  if (error) {
    return (
      <div className="center-box">
        <p className="alert" role="alert">{error}</p>
        <button className="btn o" onClick={() => void load()}>إعادة المحاولة</button>
      </div>
    )
  }
  if (!rows) return <Splash />

  const byId = new Map(items.map((i) => [i.id, i]))
  const branchName = new Map(branches.map((b) => [b.id, b.name]))
  const term = q.trim().toLowerCase()
  const list = rows.filter((r) => (r.name_snapshot + ' ' + (r.supplier ?? '')).toLowerCase().includes(term))
  const sum = list.reduce((a, r) => a + Number(r.total_cost), 0)
  const levels = stock
    .map((s) => ({ ...s, item: byId.get((s.kind === 'ingredient' ? s.ingredient_id : s.product_id) ?? '') }))
    .filter((s) => s.item && s.item.name.toLowerCase().includes(term))
    .sort((a, b) => a.item!.name.localeCompare(b.item!.name, 'ar'))

  const unit = form?.item ? byId.get(form.item)?.unit ?? '' : ''
  const nq = Number(form?.qty)
  const nt = Number(form?.total)
  const expected = before && nq > 0 && form?.total !== '' && before.qty + nq > 0
    ? (before.qty * before.avg + nt) / (before.qty + nq)
    : null

  return (
    <>
      <h1 className="t">
        المشتريات والتوريد
        <button className="btn" onClick={open} disabled={!activeBranches.length}>+ توريد جديد</button>
      </h1>

      <div className="bar">
        <input placeholder="ابحث باسم العنصر أو المورد…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="tabs">
          {PERIODS.map(([k, label]) => (
            <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{label}</button>
          ))}
        </div>
      </div>

      <div className="card tw" style={{ marginBottom: 14 }}>
        <b>سجل المشتريات · الإجمالي {f(sum)}</b>
        {rows.length === LIMIT && <p className="mu small">معروض آخر {LIMIT} عملية فقط.</p>}
        <table>
          <thead>
            <tr><th>العنصر</th><th>النوع</th><th>الكمية</th><th>التكلفة</th><th>المورد</th><th>الفرع</th><th>التاريخ</th></tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id}>
                <td>{r.name_snapshot}</td>
                <td>{KIND[r.kind]}</td>
                <td>{round(Number(r.qty))}</td>
                <td>{f(Number(r.total_cost))}</td>
                <td>{r.supplier || '—'}</td>
                <td>{branchName.get(r.branch_id) ?? '—'}</td>
                <td>{when(r.purchased_at)}</td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={7} className="empty">لا توجد مشتريات في هذه الفترة</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card tw">
        <b>متوسط التكلفة الحالي</b>
        <p className="mu small">هذا هو مصدر التكلفة في POS؛ التوريد يحدّثه تلقائياً.</p>
        <table>
          <thead>
            <tr><th>العنصر</th><th>الفرع</th><th>الرصيد</th><th>متوسط تكلفة الوحدة</th></tr>
          </thead>
          <tbody>
            {levels.map((s) => (
              <tr key={s.branch_id + s.item!.id}>
                <td>{s.item!.name}</td>
                <td>{branchName.get(s.branch_id) ?? '—'}</td>
                <td>{round(Number(s.qty))} {s.item!.unit}</td>
                <td>{Number(s.avg_cost) > 0 ? money(Number(s.avg_cost)) : <span className="neg">لم يُسجَّل</span>}</td>
              </tr>
            ))}
            {levels.length === 0 && <tr><td colSpan={4} className="empty">لا توجد أرصدة</td></tr>}
          </tbody>
        </table>
      </div>

      {form && (
        <Modal onClose={close}>
          {done ? (
            <>
              <h3>تم التوريد ✅</h3>
              <p>{done.name}</p>
              {done.level
                ? <p>المتوسط الجديد: <b>{money(done.level.avg)}</b> · الرصيد: <b>{round(done.level.qty)}</b></p>
                : <p className="alert">سُجّل التوريد، لكن تعذّرت قراءة المتوسط الجديد.</p>}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button className="btn g" type="button" onClick={open}>توريد آخر</button>
                <button className="btn o" type="button" onClick={close}>إغلاق</button>
              </div>
            </>
          ) : (
            <form onSubmit={submit} noValidate>
              <h3>توريد جديد</h3>
              <label>النوع</label>
              <select value={form.kind} onChange={(e) => set({ kind: e.target.value as Kind, item: '' })}>
                <option value="ingredient">مكوّن</option>
                <option value="product">منتج</option>
              </select>
              <label>العنصر</label>
              <select value={form.item} onChange={(e) => set({ item: e.target.value })}>
                <option value="">اختر العنصر</option>
                {items.filter((i) => i.kind === form.kind && i.selectable).map((i) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>
                ))}
              </select>
              <label>الفرع</label>
              <select value={form.branch} onChange={(e) => set({ branch: e.target.value })}>
                {activeBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              {before && (
                <p className="mu small">
                  الرصيد الحالي: {round(before.qty)} {unit} · المتوسط الحالي: {before.avg > 0 ? money(before.avg) : 'لم يُسجَّل'}
                </p>
              )}
              <div className="r2">
                <div>
                  <label>الكمية {unit && `(${unit})`}</label>
                  <input type="number" min="0" step="any" value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
                </div>
                <div>
                  <label>التكلفة الإجمالية</label>
                  <input type="number" min="0" step="any" value={form.total} onChange={(e) => set({ total: e.target.value })} />
                </div>
              </div>
              {expected !== null && <p className="mu small">المتوسط المتوقع بعد التوريد: {money(expected)}</p>}
              <label>المورد (اختياري)</label>
              <input value={form.supplier} onChange={(e) => set({ supplier: e.target.value })} />
              {msg && <p className="alert" role="alert">{msg}</p>}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button className="btn g" type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'إضافة للمخزن'}</button>
                <button className="btn o" type="button" onClick={close}>إلغاء</button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  )
}
