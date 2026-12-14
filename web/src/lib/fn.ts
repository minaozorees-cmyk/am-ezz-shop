import { supabase } from './supabase'

export type FnResult<T> = ({ ok: true } & T) | { ok: false; error: string; status?: string }

// استدعاء Edge Function بـ fetch لنقرأ جسم الرد دائماً (حتى مع 4xx).
// لو فيه جلسة نرسل توكنها (دوال المالك)، وإلا المفتاح العام (دخول PIN وربط الجهاز).
export async function callFn<T = object>(
  name: string,
  body: Record<string, unknown>,
): Promise<FnResult<T>> {
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
  const base = import.meta.env.VITE_SUPABASE_URL as string
  try {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token ?? key
    const res = await fetch(`${base}/functions/v1/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    const json = (await res.json().catch(() => null)) as FnResult<T> | null
    return json ?? { ok: false, error: 'server_error' }
  } catch {
    return { ok: false, error: 'network' }
  }
}

const MESSAGES: Record<string, string> = {
  network: 'تعذّر الاتصال بالإنترنت.',
  unauthorized: 'انتهت الجلسة، سجّل الدخول من جديد.',
  forbidden: 'ليس لديك صلاحية لهذا الإجراء.',
  invalid_name: 'اسم البائع من حرفين إلى 60 حرفًا.',
  invalid_role: 'الدور غير صالح.',
  invalid_pin: 'الرقم السري من 4 إلى 8 أرقام.',
  invalid_branch: 'الفرع غير صالح أو متوقف.',
  invalid_membership: 'الحساب غير صالح.',
  invalid_code: 'الكود غير صحيح أو انتهت صلاحيته.',
  pin_duplicate: 'هذا الرقم السري مستخدم لبائع آخر في نفس الفرع. اختر رقمًا مختلفًا.',
}

export function fnMessage(error: string): string {
  return MESSAGES[error] ?? 'حدث خطأ غير متوقع، حاول مرة أخرى.'
}
