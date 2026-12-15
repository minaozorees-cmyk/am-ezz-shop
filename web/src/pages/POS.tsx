import { useMaxDiscount } from '../lib/useMaxDiscount'
import { SYNCED_EVENT } from '../lib/offline'
import { PendingBar } from '../components/PendingBar'
import { getDevice } from '../lib/device'
import { isNetworkError, queueSale, sendSale, type SalePayload } from '../lib/offline'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { useToast } from '../toast/ToastContext'
import { supabase } from '../lib/supabase'
import { useCatalog } from '../lib/useCatalog'
import type { CatalogProduct, Variant } from '../lib/useCatalog'
import { productImage } from '../lib/productImage'
import { art } from '../lib/art'
import { f, payLabel, startOfToday } from '../lib/format'
import { Modal } from '../components/Modal'
import { Splash } from '../components/Splash'

type Pay = 'cash' | 'card' | 'wallet'
type CartLine = { key: string; productId: string; variantId: string | null; qty: number }
type ReceiptData = {
  no: number | string
  at: Date
  seller: string
  pay: Pay
  discount: number
  total: number
  items: { name: string; qty: number; price: number }[]
}

// إيموجي الأقسام الاحتياطي لو لم يُحفظ icon في قاعدة البيانات
const CE: Record<string, string> = {
  'مشويات وفراخ': '🍗', سجق: '🌭', كبدة: '🥘', برجر: '🍔', 'جبن وفطور': '🧀',
  حلويات: '🍫', بطاطس: '🍟', وجبات: '🍝', مشروبات: '🥤', إضافات: '🥣',
}

function checkoutError(err: { code?: string; message: string; hint?: string }): string {
  if (err.message === 'discount_limit_exceeded')
    return `الخصم أكبر من الحد المسموح لك (${err.hint ?? ''}% من إجمالي الفاتورة).`
  if (err.message.includes('device session')) return 'هذا الجهاز غير مفعّل أو انتهت الجلسة. سجّل الدخول من جديد.'
  if (err.code === '42501') return 'ليس لديك صلاحية البيع في هذا الفرع.'
  if (err.code === '22023') return 'بيانات الفاتورة غير صالحة أو الفرع متوقف.'
  if (err.code === '28000') return 'انتهت الجلسة، سجّل الدخول من جديد.'
  return 'تعذّر تسجيل الفاتورة. تأكد من الاتصال وأعد المحاولة (لن تتكرر الفاتورة).'
}

export default function POS() {
  const { membership, session } = useAuth()
  const { branches, activeBranches, branchId, loading: bLoading } = useBranch()
  const toast = useToast()
  const orgId = membership?.org_id
  const userId = session?.user.id
  const sellerName = membership?.display_name || session?.user.email || 'المالك'

  const { categories, products, loading, error, reload } = useCatalog(orgId, branchId)
  useEffect(() => {
    const onSynced = () => { reload(); setStatsTick((n) => n + 1) }
    window.addEventListener(SYNCED_EVENT, onSynced)
    return () => window.removeEventListener(SYNCED_EVENT, onSynced)
  }, [reload])
  const maxPct = useMaxDiscount(orgId, membership?.role === 'owner')

  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [disc, setDisc] = useState('')
  const [pay, setPay] = useState<Pay>('cash')
  const [picker, setPicker] = useState<CatalogProduct | null>(null)
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const [busy, setBusy] = useState(false)
  const [mine, setMine] = useState({ n: 0, t: 0 })
  const [statsTick, setStatsTick] = useState(0)
  // معرّف الفاتورة المعلّقة: يُعاد استخدامه لو فشل الإرسال لنفس السلة (يمنع التكرار)
  const pending = useRef<{ sig: string; id: string } | null>(null)

  // "فواتيرك اليوم" و"مبيعاتك اليوم"
  useEffect(() => {
    if (!branchId || !userId) return
    let cancelled = false
    supabase
      .from('sales')
      .select('total')
      .eq('branch_id', branchId)
      .eq('seller_user_id', userId)
      .eq('status', 'active')
      .gte('sold_at', new Date(startOfToday()).toISOString())
      .then(({ data }) => {
        if (cancelled || !data) return
        const rows = data as { total: number }[]
        setMine({ n: rows.length, t: rows.reduce((a, r) => a + Number(r.total), 0) })
      })
    return () => {
      cancelled = true
    }
  }, [branchId, userId, statsTick])

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const lines = useMemo(() => {
    const out: { key: string; product: CatalogProduct; variant: Variant | null; qty: number; price: number; name: string }[] = []
    for (const l of cart) {
      const product = productMap.get(l.productId)
      if (!product) continue
      const variant = l.variantId ? (product.variants.find((v) => v.id === l.variantId) ?? null) : null
      if (l.variantId && !variant) continue
      out.push({
        key: l.key,
        product,
        variant,
        qty: l.qty,
        price: variant ? variant.price : product.basePrice,
        name: variant ? `${product.name} (${variant.name})` : product.name,
      })
    }
    return out
  }, [cart, productMap])

  const count = lines.reduce((a, l) => a + l.qty, 0)
  const sub = lines.reduce((a, l) => a + l.price * l.qty, 0)
  const discount = Math.min(Math.max(0, Number(disc) || 0), sub)
  const total = sub - discount

  const inCart = useCallback(
    (productId: string) => cart.reduce((a, l) => a + (l.productId === productId ? l.qty : 0), 0),
    [cart],
  )

  function add(p: CatalogProduct, v?: Variant) {
    if (p.variants.length && !v) {
      setPicker(p)
      return
    }
    if (p.avl !== null && inCart(p.id) >= p.avl) {
      toast('الكمية المتاحة في المخزن: ' + p.avl)
      return
    }
    const key = `${p.id}~${v?.id ?? ''}`
    setCart((c) =>
      c.some((l) => l.key === key)
        ? c.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l))
        : [...c, { key, productId: p.id, variantId: v?.id ?? null, qty: 1 }],
    )
  }

  function change(key: string, d: number) {
    const line = lines.find((l) => l.key === key)
    if (!line) return
    if (d > 0 && line.product.avl !== null && inCart(line.product.id) >= line.product.avl) {
      toast('الكمية المتاحة في المخزن: ' + line.product.avl)
      return
    }
    setCart((c) =>
      c.flatMap((l) => {
        if (l.key !== key) return [l]
        const qty = l.qty + d
        return qty > 0 ? [{ ...l, qty }] : []
      }),
    )
  }

  function clearCart() {
    setCart([])
    setDisc('')
  }

  async function checkout() {
    if (busy || !lines.length || !branchId) return
    setBusy(true)
    const items = lines.map((l) => ({
      product_id: l.product.id,
      variant_id: l.variant?.id ?? null,
      qty: l.qty,
      price: l.price,
    }))
    const sig = JSON.stringify({ branchId, items, discount, pay })
    let pend = pending.current
    if (!pend || pend.sig !== sig) {
      pend = { sig, id: crypto.randomUUID() }
      pending.current = pend
    }

    // نفس معادلة السيرفر: الخصم لا يتجاوز نسبة من إجمالي الفاتورة (البائع/المدير فقط)
    if (maxPct !== null && discount > Math.round(sub * maxPct) / 100) {
      toast(`الخصم أكبر من المسموح (${maxPct}% من الفاتورة، أقصى ${f(Math.round(sub * maxPct) / 100)}).`)
      setBusy(false)
      return
    }
    const payload: SalePayload = {
      id: pend.id, branch_id: branchId, payment: pay, discount, items, sold_at: new Date().toISOString(),
      device_id: membership?.role === 'owner' ? undefined : getDevice()?.id,
    }
    let no: number | string = `temp-${pend.id.slice(0, 5)}`
    let paid = total
    const res = navigator.onLine ? await sendSale(payload) : null
    if (res && !res.error) {
      const done = res.data as { seq_no: number; total: number }
      no = done.seq_no
      paid = Number(done.total)
    } else if (res?.error && !isNetworkError(res.error.code, res.status)) {
      setBusy(false)
      toast(checkoutError(res.error))
      return
    } else {
      try {
        await queueSale({
          id: pend.id, userId: userId!, payload, createdAt: Date.now(), tempNo: String(no), total,
          status: 'pending', retryCount: 0,
        })
      } catch {
        setBusy(false)
        toast('تعذّر حفظ الفاتورة على الجهاز. لم يتم تسجيل البيع.')
        return
      }
      toast('تم حفظ الفاتورة على الجهاز. زامنها عند رجوع النت.')
    }
    setBusy(false)
    pending.current = null
    setReceipt({
      no,
      at: new Date(),
      seller: sellerName,
      pay,
      discount,
      total: paid,
      items: lines.map((l) => ({ name: l.name, qty: l.qty, price: l.price })),
    })
    clearCart()
    if (typeof no === 'number') reload()
    setStatsTick((n) => n + 1)
  }

  const shown = products.filter(
    (p) => (cat === 'all' || p.categoryId === cat) && p.name.includes(q.trim()),
  )
  const hour = new Date().getHours()

  // ---------- حالات خاصة ----------
  if (bLoading) return <Splash />
  if (!branchId) {
    return (
      <div className="card">
        <b>اختر الفرع أولًا</b>
        {activeBranches.length === 0 ? (
          <p className="mu">
            {branches.length === 0 ? 'لا توجد فروع بعد. ' : 'كل الفروع متوقفة. '}
            أضف فرعًا من صفحة <Link to="/branches" className="inline">الفروع</Link>.
          </p>
        ) : (
          <p className="mu">اختر الفرع من القائمة أعلى الصفحة لبدء البيع.</p>
        )}
      </div>
    )
  }
  if (loading) return <Splash text="جارٍ تحميل الأصناف…" />
  if (error) {
    return (
      <div className="center-box">
        <p className="alert" role="alert">{error}</p>
        <button className="btn o" onClick={reload}>إعادة المحاولة</button>
      </div>
    )
  }

  return (
    <>
      {userId && <PendingBar userId={userId} />}
      <section className="pb">
        <div>
          <h2>{hour < 12 ? 'صباح الخير' : 'مساء الخير'}، {sellerName}</h2>
          <p>اختر الأصناف من القائمة لبدء فاتورة جديدة</p>
          <div className="pst">
            <span><b>{mine.n}</b>فاتورة اليوم</span>
            <span><b>{f(mine.t)}</b>مبيعاتك اليوم</span>
          </div>
        </div>
        <div className="pi3">
          {['sausage', 'burger', 'liver'].map((k) => (
            <img key={k} alt="" src={art(k)} />
          ))}
        </div>
      </section>

      <div className="posw">
        <section>
          <div className="bar">
            <input placeholder="ابحث عن صنف…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="cats">
              <button className={cat === 'all' ? 'on' : ''} onClick={() => setCat('all')}>
                <span>🍽️</span>الكل
              </button>
              {categories.map((c) => (
                <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>
                  <span>{c.icon || CE[c.name] || '🍴'}</span>
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid">
            {shown.map((p) => {
              const n = inCart(p.id)
              const out = p.avl !== null && p.avl <= 0
              return (
                <button key={p.id} className={'pc' + (n ? ' in' : '')} onClick={() => add(p)} disabled={out}>
                  <img alt="" src={productImage(p)} />
                  <span className="gl" />
                  {n > 0 && <u>{n}</u>}
                  {p.avl !== null && (
                    <em className={p.avl <= p.minLevel ? 'low' : ''}>{p.avl > 0 ? `${p.avl} متاح` : 'نفد'}</em>
                  )}
                  <div className="pi">
                    <b>{p.name}</b>
                    <span>{p.variants.length ? 'من ' : ''}{f(p.price)}</span>
                  </div>
                  <i className="pl">+</i>
                </button>
              )
            })}
            {shown.length === 0 && <div className="empty">لا توجد أصناف مطابقة</div>}
          </div>
        </section>

        <aside className="cart">
          <h3>
            الفاتورة الحالية
            {count > 0 && <span className="bd">{count} قطعة</span>}
          </h3>

          {lines.length === 0 ? (
            <div className="empty">
              <img className="ce" alt="" src={art('burger')} />
              السلة فارغة
              <br />
              <small>اضغط على أي صنف لإضافته</small>
            </div>
          ) : (
            lines.map((l) => (
              <div key={l.key} className="ci">
                <img alt="" src={productImage(l.product)} />
                <span>
                  {l.name}
                  <br />
                  <small>{f(l.price)} × {l.qty} = {f(l.price * l.qty)}</small>
                </span>
                <button onClick={() => change(l.key, -1)} aria-label="إنقاص">−</button>
                <b>{l.qty}</b>
                <button onClick={() => change(l.key, 1)} aria-label="زيادة">+</button>
              </div>
            ))
          )}

          <label htmlFor="disc">خصم (ج.م)</label>
          <input id="disc" type="number" min={0} inputMode="decimal" value={disc} onChange={(e) => setDisc(e.target.value)} />

          <div className="pay">
            {(['cash', 'card', 'wallet'] as Pay[]).map((m) => (
              <button key={m} className={pay === m ? 'on' : ''} onClick={() => setPay(m)}>
                {payLabel[m]}
              </button>
            ))}
          </div>

          {discount > 0 && (
            <>
              <div className="sm"><span>المجموع</span><span>{f(sub)}</span></div>
              <div className="sm"><span>الخصم</span><span>- {f(discount)}</span></div>
            </>
          )}
          <div className="tot"><span>الإجمالي</span><span>{f(total)}</span></div>

          <button className="btn g big" onClick={() => void checkout()} disabled={!lines.length || busy}>
            {busy ? 'جارٍ التسجيل…' : 'تأكيد البيع'}
          </button>
          {lines.length > 0 && (
            <button className="btn o big" style={{ marginTop: 6 }} onClick={clearCart} disabled={busy}>
              إفراغ السلة
            </button>
          )}
        </aside>
      </div>

      {picker && (
        <Modal onClose={() => setPicker(null)}>
          <h3>{picker.name}</h3>
          <p className="mu">اختر النوع</p>
          <div className="vp">
            {picker.variants.map((v) => (
              <button
                key={v.id}
                onClick={() => {
                  add(picker, v)
                  setPicker(null)
                }}
              >
                <b>{v.name}</b>
                <span>{f(v.price)}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {receipt && (
        <Modal onClose={() => setReceipt(null)}>
          <div className="rc">
            <h3 style={{ textAlign: 'center' }}>عم عز</h3>
            <div style={{ justifyContent: 'center' }}>فاتورة رقم {receipt.no}</div>
            <div>
              <span>{receipt.at.toLocaleString('ar-EG')}</span>
              <span>{receipt.seller}</span>
            </div>
            <hr />
            {receipt.items.map((i, idx) => (
              <div key={idx}>
                <span>{i.name} × {i.qty}</span>
                <span>{f(i.qty * i.price)}</span>
              </div>
            ))}
            <hr />
            {receipt.discount > 0 && (
              <div><span>خصم</span><span>{f(receipt.discount)}</span></div>
            )}
            <div>
              <b>الإجمالي ({payLabel[receipt.pay]})</b>
              <b>{f(receipt.total)}</b>
            </div>
            <hr />
            <div style={{ justifyContent: 'center' }}>شكراً لزيارتكم</div>
          </div>
          <div className="no-p" style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button className="btn" onClick={() => window.print()}>طباعة</button>
            <button className="btn o" onClick={() => setReceipt(null)}>فاتورة جديدة</button>
          </div>
        </Modal>
      )}
    </>
  )
}
