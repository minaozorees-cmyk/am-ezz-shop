import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { AuthContext } from './AuthContext'
import type { AuthState, AuthStatus, Membership } from './AuthContext'

function arabicAuthError(err: { message: string; status?: number; code?: string }): string {
  const m = err.message.toLowerCase()
  if (m.includes('invalid login credentials')) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
  if (m.includes('email not confirmed')) return 'لم يتم تأكيد هذا البريد بعد.'
  if (err.status === 429 || err.code === 'over_request_rate_limit') return 'محاولات كثيرة، انتظر قليلًا ثم أعد المحاولة.'
  if (m.includes('fetch') || m.includes('network')) return 'تعذّر الاتصال بالإنترنت.'
  return 'تعذّر تسجيل الدخول، حاول مرة أخرى.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [membership, setMembership] = useState<Membership | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [notice, setNotice] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  // 1) متابعة الجلسة (يُطلق INITIAL_SESSION تلقائيًا عند الاشتراك).
  //    لا نستدعي Supabase داخل الـ callback لتفادي التعليق؛ نكتفي بحفظ الجلسة.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      if (!s) {
        setMembership(null)
        setStatus('signed_out')
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  // 2) عند وجود مستخدم: جلب عضويته والتأكد أنه owner.
  //    RLS يقيّد النتائج، ونضيف user_id = auth.uid صراحةً. بدون select('*').
  const userId = session?.user.id ?? null
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setStatus('loading')
    supabase
      .from('memberships')
      .select('id, org_id, branch_id, role, display_name')
      .eq('user_id', userId)
      .eq('is_active', true)
      .eq('role', 'owner')
      .limit(1)
      .then(async ({ data, error }) => {
        if (cancelled) return
        if (error) {
          setNotice('تعذّر التحقق من الصلاحية. تأكد من الاتصال ثم أعد المحاولة.')
          setStatus('error')
          return
        }
        const m = (data?.[0] as Membership | undefined) ?? null
        if (!m) {
          setNotice('هذا الحساب ليس حساب مالك.')
          await supabase.auth.signOut() // يطلق SIGNED_OUT فيرجع للدخول
          return
        }
        setMembership(m)
        setNotice(null)
        setStatus('signed_in')
      })
    return () => {
      cancelled = true
    }
  }, [userId, attempt])

  const signIn = useCallback(async (email: string, password: string) => {
    setNotice(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? arabicAuthError(error) : null
  }, [])

  const signOut = useCallback(async () => {
    setNotice(null)
    await supabase.auth.signOut()
  }, [])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const value = useMemo<AuthState>(
    () => ({ status, session, membership, notice, signIn, signOut, retry }),
    [status, session, membership, notice, signIn, signOut, retry],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
