import { useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { supabase } from '../lib/supabase'
import { ART } from '../lib/art'
import { downloadTemplate, parseProductsFile, type ParsedRow } from '../lib/productsExcel'
import { Modal } from './Modal'

type Existing = { id: string; name: string; sort_order: number }
type Cat = { id: string; name: string }

type Props = {
  orgId: string
  products: Existing[]
  categories: Cat[]
  onClose: () => void
  onDone: () => void
}

const ART_KEYS = Object.keys(ART)
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

export function ProductsImport({ orgId, products, categories, onClose, onDone }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<ParsedRow[] | null>(null)
  const [fileName, setFileName] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<string[] | null>(null)

  const byName = useMemo(() => new Map(products.map((p) => [p.name, p])), [products])
  const catByName = useMemo(() => new Map(categories.map((c) => [c.name, c])), [categories])

  const valid = (rows ?? []).filter((r) => r.errors.length === 0)
  const bad = (rows ?? []).filter((r) => r.errors.length > 0)
  const updates = valid.filter((r) => byName.has(r.name))
  const adds = valid.filter((r) => !byName.has(r.name))
  const newCats = [...new Set(valid.map((r) => r.category).filter((c): c is string => !!c && !catByName.has(c)))]

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMsg('')
    setSummary(null)
    const res = await parseProductsFile(file, ART_KEYS)
    setFileName(file.name)
    setRows(res.rows)
    if (res.fileError) setMsg(res.fileError)
  }

  const run = async () => {
    if (busy || !valid.length) return
    setBusy(true)
    setMsg('')
    const failures: string[] = []
    let created = 0
    let updated = 0
    try {
      // 1) الأقسام الجديدة
      const catId = new Map(categories.map((c) => [c.name, c.id]))
      if (newCats.length) {
        const { data: lastCat } = await supabase.from('categories').select('sort_order').eq('org_id', orgId).order('sort_order', { ascending: false }).limit(1)
        let so = Number((lastCat?.[0] as { sort_order?: number } | undefined)?.sort_order ?? 0)
        const r = await supabase.from('categories').insert(newCats.map((name) => ({ org_id: orgId, name, sort_order: ++so }))).select('id, name')
        if (r.error) throw new Error('تعذّر إنشاء الأقسام: ' + r.error.message)
        for (const c of r.data ?? []) catId.set(c.name as string, c.id as string)
      }

      const costRows: { product_id: string; unit_cost: number }[] = []

      // 2) الأصناف الجديدة (دفعات)
      let so = Math.max(0, ...products.map((p) => p.sort_order ?? 0))
      for (const part of chunks(adds, 100)) {
        const payload = part.map((r) => ({
          org_id: orgId, name: r.name, category_id: r.category ? catId.get(r.category) ?? null : null,
          base_price: r.price, art_key: r.art ?? 'burger', track_stock: r.track ?? false,
          min_level: r.min ?? 0, is_active: true, sort_order: ++so,
        }))
        const ins = await supabase.from('products').insert(payload).select('id, name')
        if (ins.error) {
          failures.push(`إضافة ${part.length} صنف: ${ins.error.message}`)
          continue
        }
        created += ins.data?.length ?? 0
        const idOf = new Map((ins.data ?? []).map((p) => [p.name as string, p.id as string]))
        for (const r of part) {
          const id = idOf.get(r.name)
          if (id && r.cost !== null) costRows.push({ product_id: id, unit_cost: r.cost })
        }
      }

      // 3) الأصناف الموجودة: نحدّث الأعمدة المذكورة فقط
      for (const part of chunks(updates, 10)) {
        await Promise.all(part.map(async (r) => {
          const id = byName.get(r.name)!.id
          const patch: Record<string, unknown> = { base_price: r.price }
          if (r.category) patch.category_id = catId.get(r.category) ?? null
          if (r.art) patch.art_key = r.art
          if (r.min !== null) patch.min_level = r.min
          if (r.track !== null) patch.track_stock = r.track
          const up = await supabase.from('products').update(patch).eq('id', id).select('id')
          if (up.error || !up.data?.length) {
            failures.push(`${r.name}: ${up.error?.message ?? 'لم يتم التحديث (صلاحية)'}`)
            return
          }
          updated++
          if (r.cost !== null) costRows.push({ product_id: id, unit_cost: r.cost })
        }))
      }

      // 4) التكاليف
      for (const part of chunks(costRows, 100)) {
        const opts = { onConflict: 'product_id' }
        let up = await supabase.from('product_costs').upsert(part.map((c) => ({ ...c, org_id: orgId })), opts)
        // لو الجدول بدون عمود org_id نعيد المحاولة بدونه
        if (up.error?.code === 'PGRST204') up = await supabase.from('product_costs').upsert(part, opts)
        if (up.error) failures.push(`حفظ ${part.length} تكلفة: ${up.error.message}`)
      }
    } catch (err) {
      failures.push(err instanceof Error ? err.message : 'خطأ غير متوقع')
    }
    setBusy(false)
    setSummary([`أُضيف ${created} صنف جديد`, `حُدّث ${updated} صنف`, ...failures.map((x) => 'فشل: ' + x)])
    onDone()
  }

  return (
    <Modal onClose={() => { if (!busy) onClose() }}>
      <h3>استيراد أصناف من Excel</h3>
      {summary ? (
        <>
          {summary.map((s, i) => (
            <p key={i} className={s.startsWith('فشل') ? 'alert' : 'mu'}>{s}</p>
          ))}
          <button className="btn g big" onClick={onClose}>تم</button>
        </>
      ) : (
        <>
          <p className="mu">
            الأصناف الموجودة (بنفس الاسم) تُحدَّث، والجديدة تُضاف. الخانة الفارغة في صنف موجود لا تغيّر شيئًا.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <button className="btn o" type="button" onClick={() => void downloadTemplate(ART_KEYS)}>تنزيل القالب</button>
            <button className="btn" type="button" onClick={() => fileRef.current?.click()}>اختيار ملف Excel</button>
            <input ref={fileRef} type="file" hidden accept=".xlsx" onChange={(e) => void onPick(e)} />
          </div>

          {rows && (
            <>
              <p className="mu">{fileName}: {rows.length} صف — جديد {adds.length}، تحديث {updates.length}، به أخطاء {bad.length}</p>
              {newCats.length > 0 && <p className="mu">أقسام ستُنشأ: {newCats.join('، ')}</p>}
              <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                {rows.filter((r) => r.errors.length || r.warnings.length).slice(0, 40).map((r) => (
                  <p key={r.line} className={r.errors.length ? 'alert' : 'mu'}>
                    سطر {r.line} {r.name && `(${r.name})`}: {[...r.errors.map((x) => x + ' — سيُتخطى'), ...r.warnings].join('، ')}
                  </p>
                ))}
              </div>
            </>
          )}
          {msg && <p className="alert" role="alert">{msg}</p>}
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button className="btn g" disabled={busy || !valid.length} onClick={() => void run()}>
              {busy ? 'جارٍ الاستيراد…' : `استيراد ${valid.length} صنف`}
            </button>
            <button className="btn o" disabled={busy} onClick={onClose}>إلغاء</button>
          </div>
        </>
      )}
    </Modal>
  )
}
