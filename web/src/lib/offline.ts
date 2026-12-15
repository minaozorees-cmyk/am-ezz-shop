import { openDB } from 'idb'
import { supabase } from './supabase'

export type SalePayload = {
  id: string; branch_id: string; sold_at: string; payment: string; discount: number; device_id?: string
  items: { product_id: string; variant_id: string | null; qty: number; price: number }[]
}
export type PendingSale = {
  id: string; userId: string; payload: SalePayload; createdAt: number; tempNo: string; total: number
  status: 'pending' | 'failed'; retryCount: number; lastError?: string
}
export const QUEUE_EVENT = 'am-queue'
export const SYNCED_EVENT = 'am-synced'

const db = () =>
  openDB('am-offline', 2, {
    upgrade(d, old) {
      if (old < 1) {
        const s = d.createObjectStore('pendingSales', { keyPath: 'id' })
        s.createIndex('createdAt', 'createdAt')
        s.createIndex('status', 'status')
        for (const name of ['cachedCatalog', 'cachedBranches', 'cachedMember']) d.createObjectStore(name)
      }
      if (old < 2) d.createObjectStore('deletedSales', { keyPath: 'id' })
    },
  })

type Cache = 'cachedCatalog' | 'cachedBranches' | 'cachedMember'
// الكاش مساعد فقط: فشله لا يوقف التطبيق
export async function cachePut(store: Cache, key: string, value: unknown) {
  try { await (await db()).put(store, value, key) } catch { /* تجاهل */ }
}
export async function cacheGet<T>(store: Cache, key: string): Promise<T | undefined> {
  try { return (await (await db()).get(store, key)) as T | undefined } catch { return undefined }
}
export async function cacheDelete(store: Cache, key: string) {
  try { await (await db()).delete(store, key) } catch { /* تجاهل */ }
}

export async function listPending(userId: string): Promise<PendingSale[]> {
  const all = (await (await db()).getAllFromIndex('pendingSales', 'createdAt')) as PendingSale[]
  return all.filter((s) => s.userId === userId)
}
const changed = () => window.dispatchEvent(new Event(QUEUE_EVENT))
export async function queueSale(sale: PendingSale) {
  await (await db()).put('pendingSales', sale)
  changed()
}

// خطأ شبكة أو خادم مؤقت: لا يُحسب كمحاولة فاشلة
export const isNetworkError = (code: string | undefined, status: number) => !code || status === 0 || status >= 502

export async function sendSale(payload: SalePayload) {
  return supabase.rpc('checkout', { p: payload }).abortSignal(AbortSignal.timeout(12000))
}

function explain(e: { code: string; message: string; hint?: string }, sale: PendingSale) {
  if (e.message === 'discount_limit_exceeded') {
    const sub = sale.payload.items.reduce((t, i) => t + i.price * i.qty, 0)
    const pct = sub ? Math.round((sale.payload.discount / sub) * 100) : 0
    return `الخصم ${pct}% أكبر من المسموح ${e.hint ?? ''}%`
  }
  if (e.code === '28000') return 'انتهت الجلسة. سجّل الدخول ثم أعد المحاولة'
  if (e.message.includes('device session')) return 'الجهاز غير مفعّل أو انتهت جلسته. أعد ربط الجهاز أو سجّل الدخول ثم أعد المحاولة'
  if (e.code === '42501') return 'ليس لديك صلاحية البيع في هذا الفرع'
  if (e.message.includes('unknown')) return 'صنف أو نوع في الفاتورة تم حذفه أو إيقافه'
  if (e.message.includes('branch')) return 'الفرع غير موجود أو متوقف'
  return e.message
}

// إعادة محاولة يدوية: تصفّر العدّاد وتعيد الفاتورة للطابور
export async function resetSale(id: string) {
  const d = await db()
  const s = (await d.get('pendingSales', id)) as PendingSale | undefined
  if (s) await d.put('pendingSales', { ...s, status: 'pending', retryCount: 0, lastError: undefined })
  changed()
}

// حذف فاتورة فاشلة نهائياً مع حفظ سجل محلي بالسبب
export async function deleteFailed(id: string, reason: string) {
  const d = await db()
  const s = (await d.get('pendingSales', id)) as PendingSale | undefined
  if (!s || s.status !== 'failed') return false
  const tx = d.transaction(['pendingSales', 'deletedSales'], 'readwrite')
  await tx.objectStore('deletedSales').put({ ...s, reason, deletedAt: Date.now() })
  await tx.objectStore('pendingSales').delete(id)
  await tx.done
  changed()
  return true
}

let running = false
// يرفع فواتير المستخدم الحالي المعلّقة فقط (الفاشلة لا تُعاد تلقائياً)، لأن السيرفر يسجّلها باسم صاحب الجلسة
export async function syncPending(userId: string, onlyId?: string) {
  const result = { done: [] as string[], failed: 0, errors: 0, offline: false }
  if (running) return result
  running = true
  try {
    const { data } = await supabase.auth.getSession()
    if (data.session?.user.id !== userId) return { ...result, offline: true }
    for (const sale of await listPending(userId)) {
      if (onlyId ? sale.id !== onlyId : sale.status !== 'pending') continue
      const { data: res, error, status } = await sendSale(sale.payload)
      if (!error) {
        await (await db()).delete('pendingSales', sale.id)
        result.done.push(`${sale.tempNo} ← #${(res as { seq_no: number }).seq_no}`)
      } else if (isNetworkError(error.code, status)) {
        result.offline = true
        break
      } else {
        const retryCount = sale.retryCount + 1
        const permanent = ['22023', '42501', '28000'].includes(error.code)
        const failed = permanent || retryCount >= 3
        await (await db()).put('pendingSales', {
          ...sale, retryCount, lastError: explain(error, sale), status: failed ? 'failed' : 'pending',
        })
        result.errors++
        if (failed) result.failed++
      }
    }
  } finally {
    running = false
    changed()
  }
  if (result.done.length) window.dispatchEvent(new Event(SYNCED_EVENT))
  return result
}
