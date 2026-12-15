import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranch } from '../branch/BranchContext'
import { supabase } from '../lib/supabase'
import { iso, reportRange, R_PERIODS, ymd, type RPeriod } from '../lib/reportRange'
import { PageHeader } from '../components/PageHeader'
import { Splash } from '../components/Splash'
import type { Opt, RCtx } from './reports/shared'
import SalesTab from './reports/SalesTab'
import ProductsTab from './reports/ProductsTab'
import SellersTab from './reports/SellersTab'
import BranchesTab from './reports/BranchesTab'
import FinancialTab from './reports/FinancialTab'
import InventoryTab from './reports/InventoryTab'
import './reports/reports.css'

type TabKey = 'sales' | 'products' | 'sellers' | 'branches' | 'financial' | 'inventory'
const TABS: [TabKey, string][] = [
  ['sales', 'المبيعات'],
  ['products', 'المنتجات'],
  ['sellers', 'البائعون'],
  ['branches', 'الفروع'],
  ['financial', 'المالي'],
  ['inventory', 'المخزون'],
]
const TITLES: Record<TabKey, string> = {
  sales: 'تقرير المبيعات', products: 'تقرير المنتجات', sellers: 'تقرير البائعين',
  branches: 'تقرير الفروع', financial: 'التقرير المالي', inventory: 'تقرير المخزون',
}

type MemberRow = { user_id: string; display_name: string | null; role: string }

export default function Reports() {
  const { membership } = useAuth()
  const orgId = membership?.org_id
  const { branches, branchId, setBranchId, loading: bLoading } = useBranch()

  const [tab, setTab] = useState<TabKey>('sales')
  const [period, setPeriod] = useState<RPeriod>('month')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sellers, setSellers] = useState<Opt[]>([])
  const [categories, setCategories] = useState<Opt[]>([])

  // قوائم الفلاتر (أعمدة صريحة، ولا نقرأ pin_hash)
  useEffect(() => {
    if (!orgId) return
    let off = false
    void Promise.all([
      supabase.from('memberships').select('user_id, display_name, role').eq('org_id', orgId),
      supabase.from('categories').select('id, name').eq('org_id', orgId).order('sort_order'),
    ]).then(([m, c]) => {
      if (off) return
      setSellers(((m.data ?? []) as MemberRow[]).map((x) => ({ id: x.user_id, name: (x.display_name || 'بدون اسم') + (x.role === 'owner' ? ' (المالك)' : '') })))
      setCategories((c.data ?? []) as Opt[])
    })
    return () => { off = true }
  }, [orgId])

  const pickPeriod = (p: RPeriod) => {
    if (p === 'custom' && (!from || !to)) {
      const now = Date.now()
      setFrom(ymd(now - 6 * 864e5))
      setTo(ymd(now))
    }
    setPeriod(p)
  }

  const range = useMemo(() => reportRange(period, from, to), [period, from, to])
  const picked = useMemo(() => branches.filter((b) => !branchId || b.id === branchId), [branches, branchId])
  const branchKey = picked.map((b) => b.id).join(',')

  const ctx: RCtx | null = useMemo(() => {
    if (!range || !picked.length) return null
    return {
      branchIds: picked.map((b) => b.id),
      range,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo',
      branchLabel: branchId ? picked[0]?.name ?? '' : 'كل الفروع',
      sellers,
      categories,
      from: iso(range.a),
      to: iso(range.b),
      prevFrom: iso(range.pa),
      prevTo: iso(range.pb),
    }
    // picked يتغير مرجعه كل رسم؛ المفتاح النصي يكفي
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, branchKey, branchId, sellers, categories])

  if (bLoading) return <Splash />

  return (
    <div className="page">
      <PageHeader title="التقارير" />

      <div className="rp-bar rp-noprint">
        <div className="tabs">
          {R_PERIODS.map(([p, label]) => (
            <button key={p} type="button" className={p === period ? 'on' : ''} onClick={() => pickPeriod(p)}>{label}</button>
          ))}
        </div>
        {period === 'custom' && (
          <>
            <input type="date" aria-label="من" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            <span className="mu">إلى</span>
            <input type="date" aria-label="إلى" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </>
        )}
        <span className="rp-sp" />
        <select aria-label="الفرع" value={branchId ?? ''} onChange={(e) => setBranchId(e.target.value || null)}>
          <option value="">كل الفروع</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.is_active ? '' : ' (متوقف)'}</option>)}
        </select>
      </div>

      <div className="rp-main-tabs rp-noprint tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={k === tab} className={k === tab ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {!ctx ? (
        <div className="card rp-state">
          <p className="alert" role="alert">
            {!range ? 'اختر تاريخ بداية ونهاية صحيحين (البداية قبل أو تساوي النهاية).' : 'لا توجد فروع لعرض تقاريرها.'}
          </p>
        </div>
      ) : (
        <>
          <div className="rp-printhead">
            <h2>{TITLES[tab]}</h2>
            <div>الفترة: {ctx.range.label} · الفرع: {ctx.branchLabel}</div>
          </div>
          {tab === 'sales' && <SalesTab ctx={ctx} />}
          {tab === 'products' && <ProductsTab ctx={ctx} />}
          {tab === 'sellers' && <SellersTab ctx={ctx} />}
          {tab === 'branches' && <BranchesTab ctx={ctx} />}
          {tab === 'financial' && <FinancialTab ctx={ctx} />}
          {tab === 'inventory' && <InventoryTab ctx={ctx} />}
        </>
      )}
    </div>
  )
}
