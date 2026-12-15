import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Branch } from './types'
import { cacheGet, cachePut } from './offline'

// يجلب فروع المؤسسة (RLS يقيّد النتائج أصلاً، ونضيف org_id صراحةً). بدون select('*').
export function useBranches(orgId: string | undefined) {
  const [branches, setBranches] = useState<Branch[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    setLoading(true)
    supabase
      .from('branches')
      .select('id, name, address, is_active')
      .eq('org_id', orgId)
      .order('created_at', { ascending: true })
      .then(async ({ data, error }) => {
        if (cancelled) return
        const saved = error ? await cacheGet<Branch[]>('cachedBranches', orgId) : undefined
        if (cancelled) return
        if (saved) {
          setError(null)
          setBranches(saved)
        } else if (error) setError('تعذّر تحميل الفروع. تأكد من الاتصال ثم أعد المحاولة.')
        else {
          setError(null)
          setBranches((data ?? []) as Branch[])
          void cachePut('cachedBranches', orgId, data ?? [])
        }
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [orgId, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { branches, loading, error, reload }
}
