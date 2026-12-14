export const DAY = 864e5

export const f = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US') + ' ج.م'
export const fk = (v: number) => (v >= 1000 ? Math.round(v / 100) / 10 + 'k' : Math.round(v) + '')

export type Period = 'today' | 'yest' | 'week' | 'month' | 'all' | 'custom'

export const startOfToday = () => {
  const n = new Date()
  return new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()
}

// نفس منطق v8: يرجع [من، إلى) بالملّي ثانية
export function periodRange(p: Period, from: string, to: string): [number, number] {
  const T = startOfToday()
  const n = new Date()
  if (p === 'today') return [T, T + DAY]
  if (p === 'yest') return [T - DAY, T]
  if (p === 'week') return [T - 6 * DAY, T + DAY]
  if (p === 'month') return [new Date(n.getFullYear(), n.getMonth(), 1).getTime(), T + DAY]
  if (p === 'all') return [0, T + DAY]
  return [
    from ? new Date(from + 'T00:00').getTime() : 0,
    to ? new Date(to + 'T00:00').getTime() + DAY : T + DAY,
  ]
}

export const payLabel: Record<string, string> = { cash: 'نقدي', card: 'بطاقة', wallet: 'محفظة' }
