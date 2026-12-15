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

const db = () =>
  openDB('am-offline', 1, {
    upgrade(d) {
      const s = d.createObjectStore('pendingSales', { keyPath: 'id' })
      s.createIndex('createdAt', 'createdAt')
      s.createIndex('status', 'status')
      for (const name of ['cachedCatalog', 'cachedBranches', 'cachedMember']) d.createObjectStore(name)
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

function explain(e: { code: string; message: string; hint?: string }) {
  if (e.message === 'discount_limit_exceeded') return `الخصم أكبر من المسموح (${e.hint ?? ''}%)`
  if (e.code === '28000') return 'انتهت الجلسة. سجّل الدخول ثم أعد المحاولة'
  if (e.code === '42501') return 'الجهاز أو الجلسة غير مفعّلة. أعد المحاولة بعد الدخول'
  if (e.message.includes('unknown')) return 'صنف أو نوع في الفاتورة تم حذفه أو إيقافه'
  return e.message
}

let running = false
// يرفع فواتير المستخدم الحالي فقط، لأن السيرفر يسجّلها باسم صاحب الجلسة
export async function syncPending(userId: string) {
  const result = { done: [] as string[], failed: 0, offline: false }
  if (running) return result
  running = true
  try {
    const { data } = await supabase.auth.getSession()
    if (data.session?.user.id !== userId) return { ...result, offline: true }
    for (const sale of await listPending(userId)) {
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
        await (await db()).put('pendingSales', {
          ...sale, retryCount, lastError: explain(error), status: permanent || retryCount >= 3 ? 'failed' : 'pending',
        })
        result.failed++
      }
    }
  } finally {
    running = false
    changed()
  }
  return result
}
