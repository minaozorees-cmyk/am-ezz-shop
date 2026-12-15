import { useEffect, useState } from 'react'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import type { Summary } from '../lib/useDashboard'
import { f, periodRange, type Period } from '../lib/format'
import { PageHeader } from '../components/PageHeader'
import { PeriodTabs } from '../components/PeriodTabs'

type Data = { total: Summary; rows: { name: string; s: Summary }[] }

export default function Accounts() {
  const { branches, branchId, loading: bLoading } = useBranch()
  const [period, setPeriod] = useState<Period>('month')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (bLoading) return
    let off = false
    setData(null)
    setError('')
    const picked = branches.filter((b) => !branchId || b.id === branchId)
    const [a, b] = periodRange(period, '', '')
    const get = async (ids: string[]) => {
      const { data, error } = await supabase.rpc('report_summary', {
        p_branches: ids, p_from: new Date(a).toISOString(), p_to: new Date(b).toISOString(),
      })
      if (error) throw error
      return data as Summary
    }
    Promise.all([get(picked.map((x) => x.id)), Promise.all(picked.map(async (x) => ({ name: x.name, s: await get([x.id]) })))])
      .then(([total, rows]) => { if (!off) setData({ total, rows }) })
      .catch(() => { if (!off) setError('تعذّر تحميل الحسابات.') })
    return () => { off = true }
  }, [branches, branchId, period, bLoading])

  const exportCsv = () => {
    if (!data) return
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const line = (name: string, s: Summary) => [name, s.net, s.cogs, s.expenses, s.net_profit]
    const table = [
      ['الفرع', 'صافي المبيعات', 'تكلفة البضاعة', 'المصروفات', 'صافي الربح'],
      ...data.rows.map((r) => line(r.name, r.s)),
      line('الإجمالي', data.total),
    ]
    const url = URL.createObjectURL(new Blob(['\uFEFF' + table.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `accounts-${period}-${new Date().toLocaleDateString('en-CA')}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const t = data?.total
  const cards: [string, string][] = t ? [
    ['صافي المبيعات', f(t.net)],
    ['عدد الفواتير', String(t.sales_count)],
    ['مجمل الربح', f(t.gross_profit)],
    ['المصروفات', f(t.expenses)],
    ['صافي الربح', f(t.net_profit)],
    ['متوسط الفاتورة', f(t.sales_count ? t.net / t.sales_count : 0)],
  ] : []

  return (
    <div className="page">
      <PageHeader title="الحسابات" action={<button className="btn o" disabled={!data} onClick={exportCsv}>تصدير Excel</button>} />
      <PeriodTabs value={period} onChange={setPeriod} />
      {error ? <p className="alert" role="alert">{error}</p> : !data ? <p className="mu">جارٍ التحميل…</p> : (
        <>
          <div className="kp">
            {cards.map(([label, value]) => <div key={label} className="card kc"><small>{label}</small><b>{value}</b></div>)}
          </div>
          <div className="card tw">
            <table>
              <thead><tr><th>الفرع</th><th>الصافي</th><th>التكلفة</th><th>المصروفات</th><th>الربح</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.name}>
                    <td>{r.name}</td><td>{f(r.s.net)}</td><td>{f(r.s.cogs)}</td><td>{f(r.s.expenses)}</td><td>{f(r.s.net_profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
