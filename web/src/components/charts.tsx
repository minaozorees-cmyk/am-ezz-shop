import type { CSSProperties, ReactNode } from 'react'
import { Icon } from '../lib/icons'
import { f, fk } from '../lib/format'

// ---------- نسبة التغيّر عن الفترة السابقة ----------
export function Delta({ cur, prev, inv = false }: { cur: number; prev?: number; inv?: boolean }) {
  if (!prev) return <span />
  const p = ((cur - prev) / Math.abs(prev)) * 100
  const up = p >= 0
  return (
    <span className={'dt ' + ((inv ? !up : up) ? 'u' : 'd')}>
      {up ? '▲' : '▼'} {Math.abs(Math.round(p))}%
    </span>
  )
}

// ---------- كارت إحصائي (Squircle) ----------
export function Sq({
  label, value, color, icon, cur, prev, inv,
}: {
  label: string
  value: ReactNode
  color: string
  icon: string
  cur?: number
  prev?: number
  inv?: boolean
}) {
  return (
    <div className="sq" style={{ '--c': color } as CSSProperties}>
      <span className="sqi"><Icon name={icon} /></span>
      <div className="sql">{label}</div>
      <b className="sqv">{value}</b>
      <div className="sqd">{cur !== undefined && <Delta cur={cur} prev={prev} inv={inv} />}</div>
      <i className="sqb" />
    </div>
  )
}

// ---------- منحنى المساحة (مبيعات + ربح) ----------
export type SeriesPoint = { l: string; v: number; p: number; n: number }

export function AreaChart({ r }: { r: SeriesPoint[] }) {
  const W = 640, H = 230, R = 12, Tp = 16, Bm = 26
  const n = r.length
  const mx = Math.max(1, ...r.map((x) => x.v))
  const dx = n > 1 ? (W - 2 * R) / (n - 1) : 0
  const X = (i: number) => W - R - i * dx
  const Y = (v: number) => H - Bm - (Math.max(0, v) / mx) * (H - Bm - Tp)
  const path = (k: 'v' | 'p') =>
    r
      .map((x, i) => {
        const px = X(i), py = Y(x[k])
        if (!i) return `M${px} ${py}`
        const qx = X(i - 1), qy = Y(r[i - 1][k]), m = (px + qx) / 2
        return `C${m} ${qy} ${m} ${py} ${px} ${py}`
      })
      .join('')
  const step = Math.ceil(n / 7)

  return (
    <svg viewBox={`0 0 ${W} ${H}`}>
      <defs>
        <linearGradient id="ga" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#f2a516" stopOpacity=".35" />
          <stop offset="1" stopColor="#f2a516" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map((k) => {
        const y = Y((mx * k) / 4)
        return (
          <g key={k}>
            <line x1={0} x2={W} y1={y} y2={y} className="gl2" strokeDasharray={k ? '4 4' : '0'} />
            <text x={2} y={y - 4}>{fk((mx * k) / 4)}</text>
          </g>
        )
      })}
      {n > 1 && (
        <>
          <path d={`${path('v')}L${X(n - 1)} ${H - Bm}L${X(0)} ${H - Bm}Z`} fill="url(#ga)" />
          <path d={path('v')} fill="none" stroke="#f2a516" strokeWidth={2.5} />
          <path d={path('p')} fill="none" stroke="#1f9d6a" strokeWidth={2.5} />
        </>
      )}
      {n <= 24 &&
        r.map((x, i) =>
          x.v ? (
            <circle key={i} cx={X(i)} cy={Y(x.v)} r={3.5} fill="#fff" stroke="#f2a516" strokeWidth={2}>
              <title>{x.l}: {f(x.v)}</title>
            </circle>
          ) : null,
        )}
      {r.map((x, i) =>
        i % step === 0 ? (
          <text key={i} x={X(i)} y={H - 8} textAnchor="middle">{x.l}</text>
        ) : null,
      )}
    </svg>
  )
}

// ---------- عدّاد الهدف الشهري ----------
export function Gauge({ v, g }: { v: number; g: number }) {
  const p = Math.min(100, (v / g) * 100)
  const a = Math.PI * (1 - p / 100)
  const x = 100 + 80 * Math.cos(a), y = 100 - 80 * Math.sin(a)
  const d = 'M20 100A80 80 0 0 1 180 100'
  return (
    <svg viewBox="0 0 200 118" className="gg">
      <defs>
        <linearGradient id="gg1" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#d6402b" />
          <stop offset=".55" stopColor="#f2a516" />
          <stop offset="1" stopColor="#1f9d6a" />
        </linearGradient>
      </defs>
      <path d={d} fill="none" className="trk" strokeWidth={16} strokeLinecap="round" />
      {p > 0 && (
        <>
          <path d={d} fill="none" stroke="url(#gg1)" strokeWidth={16} strokeLinecap="round" pathLength={100} strokeDasharray={`${p} 100`} />
          <circle cx={x} cy={y} r={7} className="kn" strokeWidth={3} />
        </>
      )}
      <text x={100} y={92} textAnchor="middle" className="gv">{Math.round((v / g) * 100)}%</text>
    </svg>
  )
}

// ---------- دونات ----------
const COLORS = ['#f2a516', '#d6402b', '#1f9d6a', '#4a7fb5', '#8a6bb5', '#9aa5ad']

export function Donut({ items }: { items: [string, number][] }) {
  const tot = items.reduce((a, x) => a + x[1], 0)
  if (!tot) return <div className="empty">لا توجد بيانات</div>
  let off = 0
  return (
    <div className="dnt">
      <svg viewBox="0 0 120 120">
        <circle cx={60} cy={60} r={42} fill="none" className="trk" strokeWidth={16} />
        {items.map((x, i) => {
          const pc = (x[1] / tot) * 100
          const len = Math.max(0, pc - 0.8)
          const el = (
            <circle
              key={x[0]}
              cx={60} cy={60} r={42} fill="none"
              stroke={COLORS[i % 6]} strokeWidth={16} pathLength={100}
              strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={-off}
              transform="rotate(-90 60 60)"
            >
              <title>{x[0]}: {f(x[1])}</title>
            </circle>
          )
          off += pc
          return el
        })}
        <text x={60} y={60} textAnchor="middle" className="dv">{fk(tot)}</text>
        <text x={60} y={74} textAnchor="middle" className="dlb">الإجمالي</text>
      </svg>
      <ul>
        {items.map((x, i) => (
          <li key={x[0]}>
            <s style={{ background: COLORS[i % 6] }} />
            {x[0]}
            <b>{Math.round((x[1] / tot) * 100)}%</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------- ساعات الذروة ----------
export function HoursChart({ hours, total }: { hours: number[]; total: number }) {
  const mx = Math.max(1, ...hours)
  const pk = hours.indexOf(Math.max(...hours))
  return (
    <>
      <div className="hh">
        {hours.slice(8, 24).map((c, k) => (
          <div key={k} className="hc" title={`${c} فاتورة`}>
            <i style={{ height: `${(c / mx) * 100}%`, opacity: 0.3 + (0.7 * c) / mx }} />
            <small>{k + 8}</small>
          </div>
        ))}
      </div>
      <div className="mu" style={{ marginTop: 8, fontSize: 13 }}>
        {total ? 'ذروة البيع عند الساعة ' + pk : 'لا توجد بيانات'}
      </div>
    </>
  )
}

// ---------- خط صغير بتدرّج (كارت المبيعات الرئيسي) ----------
export function SparkArea({ v, color }: { v: number[]; color: string }) {
  const n = v.length
  if (n < 2) return null
  const mx = Math.max(...v, 1), mn = Math.min(...v, 0), r = mx - mn || 1
  const pts = v.map((x, i) => `${(100 - (i * 100) / (n - 1)).toFixed(1)},${(34 - ((x - mn) / r) * 28).toFixed(1)}`).join(' ')
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none">
      <defs>
        <linearGradient id="sa" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`${pts} 0,38 100,38`} fill="url(#sa)" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

// ---------- زر "توليد التقرير" المتوهج (Uiverse) ----------
export function GlowButton({ onClick }: { onClick: () => void }) {
  return (
    <div className="gb-wrap">
      <button type="button" className="gb" onClick={onClick}>
        <svg className="gb-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z"
          />
        </svg>
        <div className="gb-txt">
          <div className="gb-t1"><span className="gb-l">توليد</span> <span className="gb-l">التقرير</span></div>
          <div className="gb-t2"><span className="gb-l">جاري</span> <span className="gb-l">التوليد</span></div>
        </div>
      </button>
    </div>
  )
}
