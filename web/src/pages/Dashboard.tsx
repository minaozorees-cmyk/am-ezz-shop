import { useMemo, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { useToast } from '../toast/ToastContext'
import { supabase } from '../lib/supabase'
import { useDashboard } from '../lib/useDashboard'
import { art } from '../lib/art'
import { productImage } from '../lib/productImage'
import { f, payLabel, periodRange } from '../lib/format'
import type { Period } from '../lib/format'
import { Icon } from '../lib/icons'
import { Modal } from '../components/Modal'
import { Splash } from '../components/Splash'
import { AreaChart, Donut, Gauge, GlowButton, HoursChart, Sq, SparkArea } from '../components/charts'

const PERIODS: [Period, string][] = [
  ['today', 'اليوم'],
  ['yest', 'أمس'],
  ['week', '7 أيام'],
  ['month', 'الشهر'],
  ['all', 'الكل'],
  ['custom', 'مخصص'],
]
const PERIOD_LABEL: Record<Period, string> = {
  today: 'اليوم',
  yest: 'أمس',
  week: 'آخر 7 أيام',
  month: 'هذا الشهر',
  all: 'كل الفترة',
  custom: 'الفترة المحددة',
}

export default function Dashboard() {
  const { membership } = useAuth()
  const { branches, branchId, loading: bLoading } = useBranch()
  const toast = useToast()
  const orgId = membership?.org_id

  const [period, setPeriod] = useState<Period>('today')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [goalOpen, setGoalOpen] = useState(false)
  const [goalInput, setGoalInput] = useState('')

  // الفرع المختار من الشريط العلوي، أو كل الفروع
  const branchIds = useMemo(() => (branchId ? [branchId] : branches.map((b) => b.id)), [branchId, branches])
  const [a, b] = periodRange(period, from, to)
  const { data, loading, error, reload } = useDashboard(orgId, branchIds, a, b, period !== 'all')

  async function saveGoal() {
    const v = Number(goalInput)
    if (!(v > 0) || !orgId || !data) return
    const { error: err } = await supabase
      .from('organizations')
      .update({ settings: { ...data.settings, monthly_goal: v } })
      .eq('id', orgId)
    if (err) {
      toast('تعذّر حفظ الهدف')
      return
    }
    toast('تم حفظ الهدف')
    setGoalOpen(false)
    reload()
  }

  if (bLoading) return <Splash />
  if (branches.length === 0) {
    return (
      <>
        <h1 className="t">لوحة التحكم</h1>
        <div className="card">
          لا توجد فروع بعد. أضف أول فرع من صفحة <Link to="/branches" className="inline">الفروع</Link>.
        </div>
      </>
    )
  }

  const filterBar = (
    <div className="fb card">
      <div className="tabs">
        {PERIODS.map(([k, label]) => (
          <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{label}</button>
        ))}
      </div>
      <div className="fd">
        <label htmlFor="ff">من</label>
        <input id="ff" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPeriod('custom') }} />
        <label htmlFor="ft">إلى</label>
        <input id="ft" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPeriod('custom') }} />
      </div>
      <GlowButton onClick={reload} />
    </div>
  )

  let body: ReactNode
  if (loading && !data) {
    body = <Splash text="جارٍ تجهيز التقرير…" />
  } else if (error || !data) {
    body = (
      <div className="center-box">
        <p className="alert" role="alert">{error ?? 'لا توجد بيانات.'}</p>
        <button className="btn o" onClick={reload}>إعادة المحاولة</button>
      </div>
    )
  } else {
    const { cur, prev } = data
    const net = cur.net
    const n = cur.sales_count
    const avg = n ? net / n : 0
    const prevAvg = prev && prev.sales_count ? prev.net / prev.sales_count : 0
    const margin = net ? Math.round((cur.net_profit / net) * 100) : 0
    const payItems = Object.entries(cur.by_payment).map(([k, v]): [string, number] => [payLabel[k] ?? k, Number(v)])
    const topMax = data.top[0]?.revenue || 1
    const sellerMax = data.sellers[0]?.[1] || 1

    // أين يذهب كل 100 جنيه
    const sa = net > 0 ? (cur.cogs / net) * 100 : 0
    const sb = net > 0 ? (cur.expenses / net) * 100 : 0
    const sn = Math.max(0, 100 - sa - sb)
    const st = sa + sb + sn || 1

    body = (
      <div style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
        {data.salesCount === 0 && (
          <div className="card warnbox">
            لا توجد مبيعات في هذه الفترة. ابدأ من <Link to="/pos" className="inline">نقطة البيع</Link>.
          </div>
        )}

        <div className="bento">
          <div className="sq hero" style={{ '--c': '#f2a516' } as CSSProperties}>
            <span className="chp"><Icon name="up" />{PERIOD_LABEL[period]}</span>
            <div className="sql">صافي المبيعات<i className="dot2" /></div>
            <b className="sqv">{f(net)}</b>
            <div className="sqd">{prev?.net ? <DeltaSpan cur={net} prev={prev.net} /> : null}</div>
            <div className="sqs"><SparkArea v={data.series.map((x) => x.v)} color="#f2a516" /></div>
            <i className="sqb" />
          </div>
          <div className="stk">
            <Sq label="مجمل الربح" value={f(cur.gross_profit)} color="#1f9d6a" icon="up" cur={cur.gross_profit} prev={prev?.gross_profit} />
            <Sq label="عدد الفواتير" value={n} color="#4a7fb5" icon="inv" cur={n} prev={prev?.sales_count} />
            <Sq label="متوسط الفاتورة" value={f(avg)} color="#8a6bb5" icon="avg" cur={avg} prev={prevAvg} />
          </div>
        </div>

        <div className="row3">
          <Sq label="المصروفات" value={f(cur.expenses)} color="#d6402b" icon="exp" cur={cur.expenses} prev={prev?.expenses} inv />
          <Sq
            label="صافي الربح"
            value={<span className={cur.net_profit >= 0 ? 'pos' : 'neg'}>{f(cur.net_profit)}</span>}
            color={cur.net_profit >= 0 ? '#1f9d6a' : '#d6402b'}
            icon="star"
            cur={cur.net_profit}
            prev={prev?.net_profit}
          />
          <Sq label="هامش الربح" value={margin + '%'} color="#c58a12" icon="money" />
        </div>

        <div className="two">
          <div className="card ch">
            <b>اتجاه المبيعات والربح <small className="mu">{data.series.length === 24 ? 'بالساعة' : 'يومياً'}</small></b>
            <div className="lg2">
              <span><s style={{ background: '#f2a516' }} />المبيعات</span>
              <span><s style={{ background: '#1f9d6a' }} />مجمل الربح</span>
            </div>
            <AreaChart r={data.series} />
          </div>
          <div className="card">
            <b>هدف مبيعات الشهر</b>
            <Gauge v={data.monthNet} g={data.goal} />
            <div className="gs">
              المحقق <b>{f(data.monthNet)}</b> من {f(data.goal)}
              <br />
              <button className="btn s o" style={{ marginTop: 8 }} onClick={() => { setGoalInput(String(data.goal)); setGoalOpen(true) }}>
                تعديل الهدف
              </button>
            </div>
          </div>
        </div>

        <div className="three">
          <div className="card"><b>طرق الدفع</b><Donut items={payItems} /></div>
          <div className="card"><b>المبيعات حسب القسم</b><Donut items={data.byCategory} /></div>
          <div className="card"><b>ساعات الذروة</b><HoursChart hours={data.hours} total={data.salesCount} /></div>
        </div>

        <div className="three">
          <div className="card">
            <b>الأكثر مبيعاً</b>
            {data.top.length === 0 ? (
              <div className="empty">لا توجد بيانات</div>
            ) : (
              data.top.map((t) => (
                <div key={t.key} className="rk">
                  <img alt="" src={productImage({ imagePath: t.imagePath, artKey: t.artKey, name: t.name })} />
                  <div>
                    {t.name} <small className="mu">({t.qty} قطعة)</small>
                    <div className="b"><i style={{ width: `${(t.revenue / topMax) * 100}%` }} /></div>
                  </div>
                  <b>{f(t.revenue)}</b>
                </div>
              ))
            )}
          </div>

          <div className="card">
            <b>ترتيب البائعين</b>
            {data.sellers.length === 0 ? (
              <div className="empty">لا توجد بيانات</div>
            ) : (
              data.sellers.map(([name, v]) => (
                <div key={name} className="rk">
                  <i className="av">{name.charAt(0)}</i>
                  <div>
                    {name}
                    <div className="b"><i style={{ width: `${(v / sellerMax) * 100}%` }} /></div>
                  </div>
                  <b>{f(v)}</b>
                </div>
              ))
            )}
          </div>

          <div className="card">
            <b>تنبيهات المخزن</b>
            {data.alerts.length === 0 ? (
              <div className="empty">لا توجد تنبيهات</div>
            ) : (
              data.alerts.map((x) => (
                <div key={x.key} className="rk">
                  {x.kind === 'product' ? (
                    <img alt="" src={x.imagePath || x.artKey ? productImage({ imagePath: x.imagePath, artKey: x.artKey, name: x.name }) : art('burger')} />
                  ) : (
                    <span className="dot b"><Icon name="ing" /></span>
                  )}
                  <div>{x.name}</div>
                  <b className="neg">{+x.qty.toFixed(2)} {x.unit}</b>
                </div>
              ))
            )}
          </div>
        </div>

        {net > 0 && (
          <div className="card" style={{ marginBottom: 14 }}>
            <b>أين يذهب كل 100 جنيه من المبيعات؟</b>
            <div className="st">
              <i style={{ width: `${(sa / st) * 100}%`, background: 'var(--red)' }} />
              <i style={{ width: `${(sb / st) * 100}%`, background: 'var(--gold)' }} />
              <i style={{ width: `${(sn / st) * 100}%`, background: 'var(--green)' }} />
            </div>
            <div className="lg2">
              <span><s style={{ background: 'var(--red)' }} />تكلفة البضاعة {Math.round(sa)}%</span>
              <span><s style={{ background: 'var(--gold)' }} />مصروفات {Math.round(sb)}%</span>
              <span><s style={{ background: 'var(--green)' }} />صافي الربح {Math.round(sn)}%</span>
            </div>
          </div>
        )}

        <div className="card">
          <b>آخر الحركات</b>
          {data.activity.length === 0 ? (
            <div className="empty">لا توجد حركات بعد</div>
          ) : (
            data.activity.map((x) => (
              <div key={x.key} className="ev">
                <span className={'dot ' + x.kind}>
                  <Icon name={{ s: 'pos', b: 'buy', e: 'exp' }[x.kind]} />
                </span>
                <div>
                  {x.title}
                  <small>
                    {x.detail}{' '}
                    {new Date(x.ts).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </small>
                </div>
                <b className={x.value < 0 ? 'neg' : 'pos'}>
                  {x.value < 0 ? '−' : '+'} {f(Math.abs(x.value))}
                </b>
              </div>
            ))
          )}
        </div>
      </div>
    )
  }

  return (
    <>
      <h1 className="t">لوحة التحكم</h1>
      {filterBar}
      {body}

      {goalOpen && (
        <Modal onClose={() => setGoalOpen(false)}>
          <h3>هدف مبيعات الشهر</h3>
          <label htmlFor="goal">المبلغ (ج.م)</label>
          <input id="goal" type="number" min={1} inputMode="decimal" value={goalInput} onChange={(e) => setGoalInput(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button className="btn" onClick={() => void saveGoal()}>حفظ</button>
            <button className="btn o" onClick={() => setGoalOpen(false)}>إلغاء</button>
          </div>
        </Modal>
      )}
    </>
  )
}

// مؤشر التغيّر داخل كارت المبيعات الرئيسي
function DeltaSpan({ cur, prev }: { cur: number; prev: number }) {
  const p = ((cur - prev) / Math.abs(prev)) * 100
  const up = p >= 0
  return <span className={'dt ' + (up ? 'u' : 'd')}>{up ? '▲' : '▼'} {Math.abs(Math.round(p))}%</span>
}
