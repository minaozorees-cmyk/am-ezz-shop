// نطاقات الفترات للتقارير. كلها [من، إلى) بالملّي ثانية، وبحساب التواريخ المحلية
// (وليس +24 ساعة) حتى لا تنحرف الأيام عند تغيير التوقيت الصيفي.
export type RPeriod = 'today' | 'week' | 'month' | 'lastmonth' | 'custom'

export const R_PERIODS: [RPeriod, string][] = [
  ['today', 'اليوم'],
  ['week', '7 أيام'],
  ['month', 'الشهر'],
  ['lastmonth', 'الشهر الماضي'],
  ['custom', 'مخصص'],
]

export type RRange = {
  a: number
  b: number
  /** الفترة السابقة للمقارنة */
  pa: number
  pb: number
  label: string
}

const dayStart = (d: Date, add = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime()
const monthStart = (d: Date, add = 0) => new Date(d.getFullYear(), d.getMonth() + add, 1).getTime()

export const ymd = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const parseYmd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

const fmt = (t: number) => ymd(t)

/** يرجع null إذا كانت الفترة المخصصة غير مكتملة/غير صالحة */
export function reportRange(p: RPeriod, from: string, to: string, now = new Date()): RRange | null {
  const T = dayStart(now)
  let a: number, b: number, pa: number, pb: number
  if (p === 'today') {
    a = T
    b = dayStart(now, 1)
    pa = dayStart(now, -1)
    pb = T
  } else if (p === 'week') {
    a = dayStart(now, -6)
    b = dayStart(now, 1)
    pa = dayStart(now, -13)
    pb = a
  } else if (p === 'month') {
    a = monthStart(now)
    b = dayStart(now, 1)
    pa = monthStart(now, -1)
    // نفس عدد الأيام المنقضية من الشهر السابق (بحد أقصى نهايته)
    const days = Math.round((b - a) / 864e5)
    pb = Math.min(new Date(now.getFullYear(), now.getMonth() - 1, 1 + days).getTime(), a)
  } else if (p === 'lastmonth') {
    a = monthStart(now, -1)
    b = monthStart(now)
    pa = monthStart(now, -2)
    pb = a
  } else {
    if (!from || !to) return null
    a = parseYmd(from)
    const last = parseYmd(to)
    if (Number.isNaN(a) || Number.isNaN(last) || last < a) return null
    const lastD = new Date(last)
    b = new Date(lastD.getFullYear(), lastD.getMonth(), lastD.getDate() + 1).getTime()
    const days = Math.round((b - a) / 864e5)
    const aD = new Date(a)
    pa = new Date(aD.getFullYear(), aD.getMonth(), aD.getDate() - days).getTime()
    pb = a
  }
  const lastDay = b - 864e5 // آخر يوم داخل الفترة (تقريبًا؛ يكفي للعرض)
  const label = fmt(a) === fmt(dayStart(new Date(lastDay))) ? fmt(a) : `${fmt(a)} → ${fmt(dayStart(new Date(lastDay)))}`
  return { a, b, pa, pb, label }
}

export const iso = (t: number) => new Date(t).toISOString()
