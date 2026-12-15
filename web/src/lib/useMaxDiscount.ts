import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { cacheGet, cachePut } from './offline'

// الحد الأقصى للخصم (% من الفاتورة) للبائع/المدير. null = غير معروف فلا نمنع محلياً والسيرفر هو الحكم
export function useMaxDiscount(orgId: string | undefined, isOwner: boolean) {
  const [pct, setPct] = useState<number | null>(null)
  useEffect(() => {
    if (!orgId || isOwner) return
    let off = false
    const key = `maxDiscount:${orgId}`
    void cacheGet<number>('cachedBranches', key).then((v) => { if (!off && typeof v === 'number') setPct(v) })
    supabase.from('organizations').select('settings').eq('id', orgId).maybeSingle().then(({ data, error }) => {
      if (off || error || !data) return
      const raw = (data.settings as { max_discount_pct?: number } | null)?.max_discount_pct
      const v = Math.min(100, Math.max(0, typeof raw === 'number' ? raw : 30))
      setPct(v)
      void cachePut('cachedBranches', key, v)
    })
    return () => { off = true }
  }, [orgId, isOwner])
  return pct
}
