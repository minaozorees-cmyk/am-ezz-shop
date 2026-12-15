import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { cacheDelete, cacheGet, cachePut, listPending } from '../lib/offline'
import { AuthContext } from './AuthContext'
import type { AuthState, AuthStatus, Membership } from './AuthContext'

const SESSION_CHECK_MS = 60_000
const REVOKED_MSG = 'انتهت الجلسة أو تم إيقاف هذا الجهاز أو الحساب. اطلب من المالك المساعدة.'

// لو تعذّر تجديد التوكن بسبب الشبكة تبقى الجلسة محفوظة محلياً فنستخدمها
function storedSession(): Session | null {
  try {
    const ref = new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0]
    const s = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) ?? 'null') as Session | null
    return s?.user ? s : null
  } catch {
    return null
  }
}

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
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      const s = next ?? (event === 'INITIAL_SESSION' ? storedSession() : null)
      setSession(s)
      if (!s) {
        setMembership(null)
        setStatus('signed_out')
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const endSession = useCallback(async (reason?: string) => {
    if (reason) setNotice(reason)
    await supabase.auth.signOut() // يطلق SIGNED_OUT فيرجع لشاشة الدخول
  }, [])

  // 2) عند وجود مستخدم: جلب عضويته الفعّالة (مالك أو مدير أو بائع).
  //    للبائع نتأكد أن جلسته مربوطة بجهاز فعّال. RLS يقيّد النتائج. بدون select('*').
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
      .limit(5)
      .then(async ({ data, error, status }) => {
        if (cancelled) return
        if (error) {
          const saved = !error.code || status === 0 || status >= 502 ? await cacheGet<Membership>('cachedMember', userId) : undefined
          if (cancelled) return
          if (saved) {
            setMembership(saved)
            setStatus('signed_in')
            return
          }
          setNotice('تعذّر التحقق من الصلاحية. تأكد من الاتصال ثم أعد المحاولة.')
          setStatus('error')
          return
        }
        const rows = (data ?? []) as Membership[]
        const m = rows.find((r) => r.role === 'owner') ?? rows[0] ?? null
        if (!m) {
          await cacheDelete('cachedMember', userId)
          setNotice('هذا الحساب غير مفعّل.')
          await supabase.auth.signOut()
          return
        }
        if (m.role !== 'owner') {
          const { data: alive, error: aErr } = await supabase.rpc('session_alive')
          if (cancelled) return
          // لو فشل السؤال بسبب الاتصال نكمل (وضع أوفلاين)، وإلا false = جلسة منتهية
          if (!aErr && alive === false) {
            await endSession(REVOKED_MSG)
            return
          }
        }
        void cachePut('cachedMember', userId, m)
        setMembership(m)
        setNotice(null)
        setStatus('signed_in')
      })
    return () => {
      cancelled = true
    }
  }, [userId, attempt, endSession])

  // 3) البائع/المدير: فحص دوري + عند العودة للتطبيق، حتى يتوقف فور إلغاء الجهاز.
  const nonOwner = status === 'signed_in' && membership !== null && membership.role !== 'owner'
  useEffect(() => {
    if (!nonOwner) return
    let stopped = false
    const check = async () => {
      if (stopped || !navigator.onLine) return
      const { data, error } = await supabase.rpc('session_alive')
      if (!stopped && !error && data === false) await endSession(REVOKED_MSG)
    }
    const timer = window.setInterval(() => void check(), SESSION_CHECK_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [nonOwner, endSession])

  const signIn = useCallback(async (email: string, password: string) => {
    setNotice(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? arabicAuthError(error) : null
  }, [])

  const signOut = useCallback(
    async (reason?: string) => {
      setNotice(null)
      const waiting = userId ? await listPending(userId).catch(() => []) : []
      if (waiting.length && !window.confirm(`لديك ${waiting.length} فاتورة لم تُرفع. لن تُرفع إلا بعد دخولك مرة أخرى. خروج؟`)) return
      if (membership && membership.role !== 'owner') {
        // أنهِ ربط الجلسة بالجهاز (best effort)، ثم اخرج
        await supabase.rpc('end_device_session')
      }
      await endSession(reason)
    },
    [membership, endSession, userId],
  )

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const value = useMemo<AuthState>(
    () => ({
      status, session, membership, notice, signIn, signOut, retry,
      isOwner: membership?.role === 'owner',
    }),
    [status, session, membership, notice, signIn, signOut, retry],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
