import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Shift } from './types'

const COLS = 'id, org_id, branch_id, seller_user_id, opened_at, closed_at, opening_cash, expected_cash, counted_cash, note'

// الوردية المفتوحة حالياً لهذا المستخدم (null = لا توجد). يُعاد التحميل بـ reload()
export function useOpenShift(userId: string | undefined) {
  const [shift, setShift] = useState<Shift | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setLoading(true)
    supabase
      .from('shifts')
      .select(COLS)
      .eq('seller_user_id', userId)
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError('تعذّر تحميل حالة الوردية.')
        else {
          setError(null)
          setShift((data as Shift | null) ?? null)
        }
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [userId, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { shift, loading, error, reload }
}
