import { useCallback, useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { useToast } from '../toast/ToastContext'
import { supabase } from '../lib/supabase'
import { ART, ARTL } from '../lib/art'
import { productImage } from '../lib/productImage'
import { f } from '../lib/format'
import { Modal } from '../components/Modal'
import { Splash } from '../components/Splash'
import { ProductsImport } from '../components/ProductsImport'
import { CategoriesManager } from '../components/CategoriesManager'

type Category = { id: string; name: string; icon: string | null }
type Product = {
  id: string; name: string; category_id: string | null; base_price: number; art_key: string | null
  image_path: string | null; track_stock: boolean; min_level: number; sort_order: number; is_active: boolean
}
type Data = {
  categories: Category[]
  products: Product[]
  costs: Map<string, number>
  variants: Map<string, string[]>
  recipes: Set<string>
  stock: Map<string, number>
}
type Form = {
  id: string | null; name: string; category: string; price: string; cost: string
  min: string; art: string; track: boolean; active: boolean; imagePath: string | null
}

const EMPTY: Form = {
  id: null, name: '', category: '', price: '', cost: '', min: '0', art: 'burger',
  track: false, active: true, imagePath: null,
}
const COLS = 'id, name, category_id, base_price, art_key, image_path, track_stock, min_level, sort_order, is_active'

const explain = (e: { code?: string; message: string }) =>
  e.code === '42501' || e.message.includes('row-level security') ? 'لا توجد صلاحية لهذه العملية.' : e.message

// تصغير الصورة (أقصى ضلع 640) وتحويلها إلى webp
async function toWebp(file: File): Promise<Blob> {
  const img = await createImageBitmap(file)
  const k = Math.min(1, 640 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.82))
  if (!blob || blob.type !== 'image/webp') throw new Error('المتصفح لا يدعم تحويل الصورة إلى webp')
  return blob
}

export default function Products() {
  const { membership } = useAuth()
  const { branches, branchId, loading: bLoading } = useBranch()
  const toast = useToast()
  const orgId = membership?.org_id

  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(() => Date.now())
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [managingCats, setManagingCats] = useState(false)

  const branchKey = branchId ?? branches.map((b) => b.id).join(',')

  const load = useCallback(async () => {
    if (!orgId || bLoading) return
    const ids = branchKey ? branchKey.split(',') : []
    const [c, p, pc, v, r, s] = await Promise.all([
      supabase.from('categories').select('id, name, icon').eq('org_id', orgId).order('sort_order').order('name'),
      supabase.from('products').select(COLS).eq('org_id', orgId).order('sort_order').order('name'),
      supabase.from('product_costs').select('product_id, unit_cost'),
      supabase.from('product_variants').select('product_id, name, price').eq('org_id', orgId).order('sort_order'),
      supabase.from('recipes').select('product_id').eq('org_id', orgId),
      supabase.from('v_branch_stock').select('kind, product_id, qty').in('branch_id', ids),
    ])
    const failed = [c, p, pc, v, r, s].find((x) => x.error)
    if (failed?.error) {
      setError('تعذّر تحميل المنتجات: ' + explain(failed.error))
      return
    }
    const variants = new Map<string, string[]>()
    for (const x of v.data ?? []) {
      variants.set(x.product_id, [...(variants.get(x.product_id) ?? []), `${x.name} ${x.price}`])
    }
    const stock = new Map<string, number>()
    for (const x of s.data ?? []) {
      if (x.kind === 'product' && x.product_id) stock.set(x.product_id, (stock.get(x.product_id) ?? 0) + Number(x.qty))
    }
    setData({
      categories: (c.data ?? []) as Category[],
      products: (p.data ?? []) as Product[],
      costs: new Map((pc.data ?? []).map((x) => [x.product_id as string, Number(x.unit_cost)])),
      variants,
      recipes: new Set((r.data ?? []).map((x) => x.product_id as string)),
      stock,
    })
    setError(null)
  }, [orgId, bLoading, branchKey])

  useEffect(() => void load(), [load])

  const close = useCallback(() => {
    setForm(null)
    setFile(null)
    setConfirmDel(false)
    setMsg(null)
  }, [])

  const set = (patch: Partial<Form>) => setForm((x) => (x ? { ...x, ...patch } : x))

  const edit = (p: Product) =>
    setForm({
      id: p.id, name: p.name, category: p.category_id ?? '', price: String(p.base_price),
      cost: String(data?.costs.get(p.id) ?? ''), min: String(p.min_level), art: p.art_key ?? 'burger',
      track: p.track_stock, active: p.is_active, imagePath: p.image_path,
    })

  async function saveCost(productId: string, value: string) {
    if (value.trim() === '') {
      if (!data?.costs.has(productId)) return null
      return (await supabase.from('product_costs').delete().eq('product_id', productId)).error
    }
    const row = { product_id: productId, unit_cost: Number(value) }
    const opts = { onConflict: 'product_id' }
    const first = await supabase.from('product_costs').upsert({ ...row, org_id: orgId }, opts)
    // لو الجدول بدون عمود org_id نعيد المحاولة بدونه
    if (first.error?.code === 'PGRST204') return (await supabase.from('product_costs').upsert(row, opts)).error
    return first.error
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!form || !orgId || !data || busy) return
    const name = form.name.trim()
    const price = Number(form.price)
    if (!name) return setMsg('أدخل اسم الصنف.')
    if (!(price > 0)) return setMsg('أدخل سعر بيع أكبر من صفر.')
    if (Number(form.cost) < 0 || Number(form.min) < 0) return setMsg('القيم السالبة غير مسموحة.')
    setBusy(true)
    setMsg(null)
    try {
      const row = {
        name, category_id: form.category || null, base_price: price, art_key: form.art,
        track_stock: form.track, min_level: Number(form.min) || 0, is_active: form.active,
      }
      let id = form.id
      if (id) {
        const r = await supabase.from('products').update(row).eq('id', id).select('id')
        if (r.error) throw new Error(explain(r.error))
        if (!r.data?.length) throw new Error('لم يتم الحفظ (لا توجد صلاحية أو الصنف محذوف).')
      } else {
        const sort_order = Math.max(0, ...data.products.map((p) => p.sort_order ?? 0)) + 1
        const r = await supabase.from('products').insert({ ...row, org_id: orgId, sort_order }).select('id').single()
        if (r.error) throw new Error(explain(r.error))
        id = r.data.id as string
        set({ id }) // لو فشلت خطوة لاحقة لا يتكرر الصنف عند إعادة الحفظ
      }
      if (file) {
        const path = `${orgId}/${id}.webp`
        const up = await supabase.storage
          .from('product-images')
          .upload(path, await toWebp(file), { upsert: true, contentType: 'image/webp', cacheControl: '60' })
        if (up.error) throw new Error('حُفظ الصنف لكن فشل رفع الصورة: ' + up.error.message)
        const r = await supabase.from('products').update({ image_path: path }).eq('id', id)
        if (r.error) throw new Error('رُفعت الصورة لكن لم تُربط بالصنف: ' + explain(r.error))
        setVersion(Date.now())
      }
      const costErr = await saveCost(id!, form.cost)
      if (costErr) throw new Error('حُفظ الصنف لكن فشل حفظ التكلفة: ' + explain(costErr))
      toast('تم الحفظ')
      close()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'تعذّر الحفظ.')
    } finally {
      setBusy(false)
      void load()
    }
  }

  async function remove() {
    if (!form?.id || busy) return
    setBusy(true)
    const r = await supabase.from('products').delete().eq('id', form.id).select('id')
    setBusy(false)
    if (r.error) {
      return setMsg(
        r.error.code === '23503'
          ? 'الصنف مرتبط بسجلات أخرى فلا يمكن حذفه. أوقفه بإلغاء «مفعّل». ' + (r.error.details ?? '')
          : explain(r.error),
      )
    }
    if (!r.data?.length) return setMsg('لم يتم الحذف (لا توجد صلاحية).')
    if (form.imagePath) await supabase.storage.from('product-images').remove([form.imagePath])
    toast('تم حذف الصنف')
    close()
    void load()
  }

  if (error) {
    return (
      <div className="center-box">
        <p className="alert" role="alert">{error}</p>
        <button className="btn o" onClick={() => void load()}>إعادة المحاولة</button>
      </div>
    )
  }
  if (!data) return <Splash />

  const catName = new Map(data.categories.map((c) => [c.id, c.name]))
  const list = data.products.filter((p) => (!cat || p.category_id === cat) && p.name.includes(q.trim()))
  const img = (p: Product) => {
    const src = productImage({ imagePath: p.image_path, artKey: p.art_key, name: p.name })
    return p.image_path ? `${src}?v=${version}` : src
  }

  return (
    <>
      <h1 className="t">
        المنتجات
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="btn o" onClick={() => setManagingCats(true)}>الأقسام</button>
          <button className="btn o" onClick={() => setImporting(true)}>استيراد من Excel</button>
          <button className="btn" onClick={() => setForm({ ...EMPTY, category: cat })}>+ صنف جديد</button>
        </span>
      </h1>

      <div className="bar">
        <input placeholder="ابحث عن صنف…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="fs" aria-label="القسم" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">كل الأقسام</option>
          {data.categories.map((c) => (
            <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
          ))}
        </select>
      </div>

      <div className="card tw">
        <table>
          <thead>
            <tr><th></th><th>الصنف</th><th>القسم</th><th>السعر</th><th>التكلفة</th><th>المخزون</th><th>الحالة</th><th></th></tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const cost = data.costs.get(p.id)
              const qty = data.stock.get(p.id) ?? 0
              const vars = data.variants.get(p.id)
              return (
                <tr key={p.id}>
                  <td><img className="thumb" style={{ width: 46, height: 46 }} alt="" src={img(p)} /></td>
                  <td>{p.name}</td>
                  <td>{(p.category_id && catName.get(p.category_id)) || '—'}</td>
                  <td>{vars ? vars.join(' / ') : f(Number(p.base_price))}</td>
                  <td>{data.recipes.has(p.id) ? 'من المكونات' : cost === undefined ? <span className="neg">بدون</span> : f(cost)}</td>
                  <td className={p.track_stock && qty <= p.min_level ? 'neg' : ''}>
                    {data.recipes.has(p.id) ? 'من المكونات' : p.track_stock ? qty : '—'}
                  </td>
                  <td><span className={p.is_active ? 'bd' : 'bd v'}>{p.is_active ? 'مفعّل' : 'متوقف'}</span></td>
                  <td><button className="btn s o" onClick={() => edit(p)}>تعديل</button></td>
                </tr>
              )
            })}
            {list.length === 0 && <tr><td colSpan={8} className="empty">لا توجد أصناف مطابقة</td></tr>}
          </tbody>
        </table>
      </div>

      {managingCats && orgId && (
        <CategoriesManager
          orgId={orgId}
          onClose={() => { setManagingCats(false); setCat('') }}
          onChanged={() => void load()}
        />
      )}

      {importing && orgId && (
        <ProductsImport
          orgId={orgId}
          products={data.products.map((p) => ({ id: p.id, name: p.name, sort_order: p.sort_order }))}
          categories={data.categories.map((c) => ({ id: c.id, name: c.name }))}
          onClose={() => setImporting(false)}
          onDone={() => void load()}
        />
      )}

      {form && (
        <Modal onClose={close}>
          <form onSubmit={save} noValidate>
            <h3>{form.id ? 'تعديل صنف' : 'صنف جديد'}</h3>
            <label>اسم الصنف</label>
            <input value={form.name} onChange={(e) => set({ name: e.target.value })} />
            <label>القسم</label>
            <select value={form.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">بدون قسم</option>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <div className="r2">
              <div>
                <label>سعر البيع</label>
                <input type="number" min="0" step="any" value={form.price} onChange={(e) => set({ price: e.target.value })} />
              </div>
              <div>
                <label>التكلفة</label>
                <input type="number" min="0" step="any" value={form.cost} onChange={(e) => set({ cost: e.target.value })} />
              </div>
              <div>
                <label>حد التنبيه</label>
                <input type="number" min="0" step="any" value={form.min} onChange={(e) => set({ min: e.target.value })} />
              </div>
              <div>
                <label>الرسم الافتراضي</label>
                <select value={form.art} onChange={(e) => set({ art: e.target.value })}>
                  {Object.keys(ART).map((k) => <option key={k} value={k}>{ARTL[k] ?? k}</option>)}
                </select>
              </div>
            </div>
            {form.id && data.variants.has(form.id) && (
              <p className="mu small">هذا الصنف له أنواع، ونقطة البيع تستخدم أسعار الأنواع. تعديلها غير متاح في هذه الدفعة.</p>
            )}
            <label>صورة الصنف</label>
            <input type="file" accept="image/*" onChange={(e: ChangeEvent<HTMLInputElement>) => setFile(e.target.files?.[0] ?? null)} />
            <label>
              <input type="checkbox" style={{ width: 'auto' }} checked={form.track} onChange={(e) => set({ track: e.target.checked })} /> متابعة المخزون
            </label>
            <label>
              <input type="checkbox" style={{ width: 'auto' }} checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> مفعّل (يظهر في نقطة البيع)
            </label>

            {msg && <p className="alert" role="alert">{msg}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
              <button className="btn g" type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
              <button className="btn o" type="button" onClick={close}>إلغاء</button>
              {form.id && (
                <button
                  className="btn d" type="button" disabled={busy} style={{ marginInlineStart: 'auto' }}
                  onClick={() => (confirmDel ? void remove() : setConfirmDel(true))}
                >
                  {confirmDel ? 'اضغط مرة أخرى لتأكيد الحذف' : 'حذف'}
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
