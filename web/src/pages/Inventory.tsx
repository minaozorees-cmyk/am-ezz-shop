import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { useToast } from '../toast/ToastContext'
import { supabase } from '../lib/supabase'
import { f } from '../lib/format'
import { Modal } from '../components/Modal'
import { Splash } from '../components/Splash'

type Kind = 'ingredient' | 'product'
type Item = { key: string; id: string; kind: Kind; name: string; unit: string; cost: number | null; min: number }
type Stock = { branch_id: string; kind: Kind; ingredient_id: string | null; product_id: string | null; qty: number; avg_cost: number | null }
type Move = { id: string; branch_id: string; kind: Kind; ingredient_id: string | null; product_id: string | null; delta: number; reason: string | null; note: string | null; created_at: string }
type IngForm = { id: string | null; name: string; unit: string; cost: string; min: string; qty: string }
type Dialog =
  | { type: 'ingredient'; form: IngForm }
  | { type: 'qty'; item: Item; qty: string; note: string }
  | { type: 'min'; item: Item; min: string }
  | { type: 'log'; item: Item | null; rows: Move[] | null }

const REASON: Record<string, string> = {
  sale: 'بيع', purchase: 'توريد', adjust: 'تعديل رصيد', adjustment: 'تعديل رصيد', void: 'إلغاء فاتورة',
}
const stockKey = (r: { kind: Kind; ingredient_id: string | null; product_id: string | null }) =>
  `${r.kind}:${r.kind === 'ingredient' ? r.ingredient_id : r.product_id}`
const round = (n: number) => Math.round(n * 1000) / 1000

export default function Inventory() {
  const { membership } = useAuth()
  const { branches, branchId, loading: bLoading } = useBranch()
  const toast = useToast()
  const orgId = membership?.org_id

  const [items, setItems] = useState<Item[] | null>(null)
  const [stock, setStock] = useState<Stock[]>([])
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<Kind | ''>('')
  const [lowOnly, setLowOnly] = useState(false)
  const [dlg, setDlg] = useState<Dialog | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const branchKey = branchId ?? branches.map((b) => b.id).join(',')

  const load = useCallback(async () => {
    if (!orgId || bLoading) return
    const ids = branchKey ? branchKey.split(',') : []
    const [g, p, pc, s] = await Promise.all([
      supabase.from('ingredients').select('id, name, unit, cost, min_level').eq('org_id', orgId).eq('is_active', true).order('name'),
      supabase.from('products').select('id, name, min_level').eq('org_id', orgId).eq('track_stock', true).eq('is_active', true).order('name'),
      supabase.from('product_costs').select('product_id, unit_cost'),
      supabase.from('branch_stock').select('branch_id, kind, ingredient_id, product_id, qty, avg_cost').in('branch_id', ids),
    ])
    const failed = [g, p, pc, s].find((x) => x.error)
    if (failed?.error) return setError('تعذّر تحميل المخزن: ' + failed.error.message)
    const costs = new Map((pc.data ?? []).map((x) => [x.product_id as string, Number(x.unit_cost)]))
    setItems([
      ...(g.data ?? []).map((x): Item => ({ key: 'ingredient:' + x.id, id: x.id, kind: 'ingredient', name: x.name, unit: x.unit ?? '', cost: x.cost === null ? null : Number(x.cost), min: Number(x.min_level) })),
      ...(p.data ?? []).map((x): Item => ({ key: 'product:' + x.id, id: x.id, kind: 'product', name: x.name, unit: 'قطعة', cost: costs.get(x.id) ?? null, min: Number(x.min_level) })),
    ])
    setStock((s.data ?? []) as Stock[])
    setError(null)
  }, [orgId, bLoading, branchKey])

  useEffect(() => void load(), [load])

  const close = useCallback(() => {
    setDlg(null)
    setMsg(null)
  }, [])

  // الكمية ومتوسط التكلفة للفرع المختار، أو مجموع كل الفروع
  const totals = new Map<string, { qty: number; value: number; priced: number; rows: number }>()
  for (const r of stock) {
    const t = totals.get(stockKey(r)) ?? { qty: 0, value: 0, priced: 0, rows: 0 }
    const qty = Number(r.qty)
    t.qty += qty
    t.rows += 1
    if (Number(r.avg_cost) > 0 && qty > 0) {
      t.value += qty * Number(r.avg_cost)
      t.priced += qty
    }
    totals.set(stockKey(r), t)
  }
  const qtyOf = (i: Item) => round(totals.get(i.key)?.qty ?? 0)
  const costOf = (i: Item) => {
    const t = totals.get(i.key)
    return t && t.priced ? t.value / t.priced : i.cost
  }
  // نفس منطق تنبيهات لوحة التحكم
  const isLow = (i: Item) =>
    qtyOf(i) <= i.min && (i.kind === 'product' || i.min > 0 || totals.has(i.key))

  async function openLog(item: Item | null) {
    setDlg({ type: 'log', item, rows: null })
    setMsg(null)
    let query = supabase
      .from('stock_movements')
      .select('id, branch_id, kind, ingredient_id, product_id, delta, reason, note, created_at')
      .in('branch_id', branchKey ? branchKey.split(',') : [])
    if (item) query = query.eq(item.kind === 'ingredient' ? 'ingredient_id' : 'product_id', item.id)
    const { data, error: err } = await query.order('created_at', { ascending: false }).limit(100)
    if (err) setMsg('تعذّر تحميل السجل: ' + err.message)
    setDlg((d) => (d?.type === 'log' && d.item === item ? { ...d, rows: (data ?? []) as Move[] } : d))
  }

  const adjust = async (k: Kind, id: string, qty: number, note: string) => {
    const { error: err } = await supabase.rpc('adjust_stock', {
      p_branch: branchId, p_kind: k, p_item: id, p_new_qty: qty, p_note: note,
    })
    if (err) throw new Error('فشل تعديل الرصيد: ' + err.message)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!dlg || !orgId || busy) return
    setBusy(true)
    setMsg(null)
    try {
      if (dlg.type === 'qty') {
        const n = Number(dlg.qty)
        if (dlg.qty.trim() === '' || !(n >= 0)) throw new Error('أدخل كمية صحيحة (صفر أو أكثر).')
        await adjust(dlg.item.kind, dlg.item.id, n, dlg.note.trim())
      } else if (dlg.type === 'min') {
        const n = Number(dlg.min)
        if (!(n >= 0)) throw new Error('أدخل حدًا صحيحًا.')
        const table = dlg.item.kind === 'ingredient' ? 'ingredients' : 'products'
        const r = await supabase.from(table).update({ min_level: n }).eq('id', dlg.item.id).select('id')
        if (r.error || !r.data?.length) throw new Error(r.error?.message ?? 'لم يتم الحفظ (لا توجد صلاحية).')
      } else if (dlg.type === 'ingredient') {
        const x = dlg.form
        if (!x.name.trim() || !x.unit.trim()) throw new Error('أدخل اسم المكوّن والوحدة.')
        const cost = Number(x.cost || 0)
        const min = Number(x.min || 0)
        const qty = Number(x.qty || 0)
        if (!(cost >= 0 && min >= 0 && qty >= 0)) throw new Error('القيم السالبة غير مسموحة.')
        const row = { name: x.name.trim(), unit: x.unit.trim(), cost, min_level: min }
        const r = x.id
          ? await supabase.from('ingredients').update(row).eq('id', x.id).select('id').single()
          : await supabase.from('ingredients').insert({ ...row, org_id: orgId, is_active: true }).select('id').single()
        if (r.error) throw new Error(r.error.message)
        if (!x.id && qty > 0) {
          // لو فشل الرصيد يظل المكوّن محفوظًا ولا يتكرر عند إعادة المحاولة
          setDlg({ type: 'ingredient', form: { ...x, id: r.data.id as string } })
          await adjust('ingredient', r.data.id as string, qty, 'رصيد أول المدة')
        }
        // إعادة محاولة الرصيد الأولي بعد فشل سابق
        else if (x.id && qty > 0) await adjust('ingredient', x.id, qty, 'رصيد أول المدة')
      }
      toast('تم الحفظ')
      close()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'تعذّر الحفظ.')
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
  if (!items) return <Splash />

  const low = items.filter(isLow)
  const list = items.filter((i) => (!kind || i.kind === kind) && (!lowOnly || isLow(i)) && i.name.includes(q.trim()))
  const byKey = new Map(items.map((i) => [i.key, i.name]))
  const branchName = new Map(branches.map((b) => [b.id, b.name]))
  const setIng = (form: IngForm, patch: Partial<IngForm>) => setDlg({ type: 'ingredient', form: { ...form, ...patch } })
  const newIng = { id: null, name: '', unit: 'كجم', cost: '', min: '0', qty: '' }

  return (
    <>
      <h1 className="t">
        المخزن
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="btn s o" onClick={() => void openLog(null)}>سجل الحركات</button>
          <button className="btn" onClick={() => setDlg({ type: 'ingredient', form: newIng })}>+ مكوّن جديد</button>
        </span>
      </h1>

      {low.length > 0 && (
        <div className="card warnbox">
          ⚠ {low.length} عنصر وصل لحد التنبيه{' '}
          <button className="btn s o" onClick={() => setLowOnly((v) => !v)}>{lowOnly ? 'عرض الكل' : 'عرضها'}</button>
        </div>
      )}
      {!branchId && <p className="mu small">الأرصدة مجموع كل الفروع. اختر فرعًا من الأعلى لتعديل الرصيد.</p>}

      <div className="bar">
        <input placeholder="ابحث…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="tabs">
          {([['', 'الكل'], ['ingredient', 'المكوّنات'], ['product', 'المنتجات']] as const).map(([k, label]) => (
            <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{label}</button>
          ))}
        </div>
      </div>

      <div className="card tw">
        <table>
          <thead>
            <tr><th>العنصر</th><th>النوع</th><th>الكمية</th><th>تكلفة الوحدة</th><th>حد التنبيه</th><th>الحالة</th><th></th></tr>
          </thead>
          <tbody>
            {list.map((i) => {
              const cost = costOf(i)
              return (
                <tr key={i.key}>
                  <td>{i.name}</td>
                  <td>{i.kind === 'ingredient' ? 'مكوّن' : 'منتج'}</td>
                  <td className={isLow(i) ? 'neg' : ''}>{qtyOf(i)} {i.unit}</td>
                  <td>{cost === null ? '—' : f(cost)}</td>
                  <td>{i.min}</td>
                  <td><span className={isLow(i) ? 'bd v' : 'bd'}>{qtyOf(i) <= 0 ? 'نفد' : isLow(i) ? 'منخفض' : 'جيد'}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn s o" disabled={!branchId} onClick={() => setDlg({ type: 'qty', item: i, qty: String(qtyOf(i)), note: '' })}>الرصيد</button>{' '}
                    <button className="btn s o" onClick={() => setDlg({ type: 'min', item: i, min: String(i.min) })}>الحد</button>{' '}
                    {i.kind === 'ingredient' && (
                      <button className="btn s o" onClick={() => setDlg({ type: 'ingredient', form: { id: i.id, name: i.name, unit: i.unit, cost: String(i.cost ?? ''), min: String(i.min), qty: '' } })}>تعديل</button>
                    )}{' '}
                    <button className="btn s o" onClick={() => void openLog(i)}>السجل</button>
                  </td>
                </tr>
              )
            })}
            {list.length === 0 && <tr><td colSpan={7} className="empty">لا توجد عناصر</td></tr>}
          </tbody>
        </table>
      </div>

      {dlg && (
        <Modal onClose={close}>
          <form onSubmit={submit} noValidate>
            {dlg.type === 'qty' && (
              <>
                <h3>تعديل رصيد: {dlg.item.name}</h3>
                <p className="mu small">{branchName.get(branchId ?? '')}</p>
                <label>الكمية الفعلية الجديدة ({dlg.item.unit})</label>
                <input type="number" min="0" step="any" value={dlg.qty} onChange={(e) => setDlg({ ...dlg, qty: e.target.value })} />
                <label>ملاحظة</label>
                <input value={dlg.note} onChange={(e) => setDlg({ ...dlg, note: e.target.value })} />
              </>
            )}
            {dlg.type === 'min' && (
              <>
                <h3>حد التنبيه: {dlg.item.name}</h3>
                <p className="mu small">يُطبَّق على كل الفروع.</p>
                <input type="number" min="0" step="any" value={dlg.min} onChange={(e) => setDlg({ ...dlg, min: e.target.value })} />
              </>
            )}
            {dlg.type === 'ingredient' && (
              <>
                <h3>{dlg.form.id ? 'تعديل مكوّن' : 'مكوّن جديد'}</h3>
                <label>الاسم</label>
                <input value={dlg.form.name} onChange={(e) => setIng(dlg.form, { name: e.target.value })} />
                <div className="r2">
                  <div>
                    <label>الوحدة</label>
                    <input value={dlg.form.unit} onChange={(e) => setIng(dlg.form, { unit: e.target.value })} />
                  </div>
                  <div>
                    <label>تكلفة الوحدة</label>
                    <input type="number" min="0" step="any" value={dlg.form.cost} onChange={(e) => setIng(dlg.form, { cost: e.target.value })} />
                  </div>
                  <div>
                    <label>حد التنبيه</label>
                    <input type="number" min="0" step="any" value={dlg.form.min} onChange={(e) => setIng(dlg.form, { min: e.target.value })} />
                  </div>
                  {branchId && (!dlg.form.id || dlg.form.qty !== '') && (
                    <div>
                      <label>الرصيد الأولي</label>
                      <input type="number" min="0" step="any" value={dlg.form.qty} onChange={(e) => setIng(dlg.form, { qty: e.target.value })} />
                    </div>
                  )}
                </div>
              </>
            )}
            {dlg.type === 'log' && (
              <>
                <h3>سجل الحركات{dlg.item ? `: ${dlg.item.name}` : ''}</h3>
                <p className="mu small">آخر 100 حركة</p>
                {!dlg.rows ? <Splash /> : dlg.rows.length === 0 ? <div className="empty">لا توجد حركات</div> : (
                  <div style={{ maxHeight: '55vh', overflow: 'auto' }}>
                    {dlg.rows.map((m) => (
                      <p key={m.id} style={{ borderBottom: '1px solid var(--line)', padding: '8px 0' }}>
                        <b className={m.delta < 0 ? 'neg' : 'pos'} dir="ltr">{m.delta > 0 ? '+' : ''}{round(Number(m.delta))}</b>{' '}
                        {byKey.get(stockKey(m)) ?? 'عنصر غير معروض'} · {REASON[m.reason ?? ''] ?? m.reason}
                        <br />
                        <small className="mu">
                          {new Date(m.created_at).toLocaleString('ar-EG')} · {branchName.get(m.branch_id)}{m.note ? ` · ${m.note}` : ''}
                        </small>
                      </p>
                    ))}
                  </div>
                )}
              </>
            )}

            {msg && <p className="alert" role="alert">{msg}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              {dlg.type !== 'log' && <button className="btn g" type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>}
              <button className="btn o" type="button" onClick={close}>إغلاق</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
