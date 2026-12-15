import type { Period } from '../lib/format'

const OPTIONS: [Period, string][] = [['today', 'اليوم'], ['week', '7 أيام'], ['month', 'الشهر'], ['all', 'الكل']]

export function PeriodTabs({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="tabs">
      {OPTIONS.map(([p, label]) => (
        <button key={p} type="button" className={p === value ? 'on' : ''} onClick={() => onChange(p)}>{label}</button>
      ))}
    </div>
  )
}
