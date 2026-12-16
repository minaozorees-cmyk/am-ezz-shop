import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { BranchProvider } from '../branch/BranchProvider'
import { useBranch } from '../branch/BranchContext'
import { useTheme } from '../theme/ThemeContext'
import { Icon, Logo } from '../lib/icons'
import { BUILD } from '../lib/build'
import { BACKUP_STALE_DAYS, getLastBackup } from '../lib/backupApi'

type NavItem = { to?: string; icon: string; label: string }

// العناصر بدون `to` صفحاتها قادمة في المراحل التالية
const NAV: NavItem[] = [
  { to: '/pos', icon: 'pos', label: 'نقطة البيع' },
  { to: '/dashboard', icon: 'dash', label: 'لوحة التحكم' },
  { to: '/branches', icon: 'branch', label: 'الفروع' },
  { to: '/sellers', icon: 'staff', label: 'البائعون والأجهزة' },
  { to: '/invoices', icon: 'inv', label: 'الفواتير' },
  { to: '/shifts', icon: 'shift', label: 'الورديات' },
  { to: '/products', icon: 'prod', label: 'المنتجات' },
  { to: '/inventory', icon: 'ing', label: 'المخزن' },
  { to: '/purchases', icon: 'buy', label: 'المشتريات' },
  { to: '/expenses', icon: 'exp', label: 'المصروفات' },
  { to: '/accounts', icon: 'acc', label: 'الحسابات' },
  { to: '/reports', icon: 'rep', label: 'التقارير' },
  { to: '/backup', icon: 'backup', label: 'النسخ الاحتياطي' },
]

function Shell() {
  const { membership, session, signOut } = useAuth()
  const { theme, toggle } = useTheme()
  const { branches, activeBranches, branchId, setBranchId, lockedBranch } = useBranch()

  const lastBackup = getLastBackup()
  const backupDays = lastBackup ? Math.floor((Date.now() - lastBackup.getTime()) / 86_400_000) : null
  const backupStale = backupDays === null || backupDays >= BACKUP_STALE_DAYS

  const name = membership?.display_name || session?.user.email || 'المالك'
  const today = new Date().toLocaleDateString('ar-EG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="app">
      <nav className="side">
        <div className="brand">
          <span className="lm"><Logo /></span>
          <div>
            عم عز
            <small>إدارة المبيعات والحسابات</small>
          </div>
        </div>

        <div className="nv">
          {NAV.map((n) =>
            n.to ? (
              <NavLink key={n.label} to={n.to} className={({ isActive }) => 'n' + (isActive ? ' on' : '')}>
                <Icon name={n.icon} />
                <span>{n.label}</span>
              </NavLink>
            ) : (
              <button key={n.label} type="button" className="n soon" disabled title="قريبًا">
                <Icon name={n.icon} />
                <span>{n.label}</span>
              </button>
            ),
          )}
        </div>

        <div className="sp" />
        <button type="button" className="n" onClick={() => void signOut()}>
          <Icon name="out" />
          <span>تسجيل الخروج</span>
        </button>
      </nav>

      <main className="main">
        <header className="top">
          <div>
            <b>عم عز</b>
            <small>{today} · {BUILD}</small>
          </div>
          <div className="tr">
            <select
              className="fs"
              aria-label="الفرع"
              value={branchId ?? ''}
              disabled={!!lockedBranch}
              title={lockedBranch ? `لديك وردية مفتوحة على ${lockedBranch.name} — أغلقها أولاً لتغيير الفرع` : undefined}
              onChange={(e) => setBranchId(e.target.value || null)}
            >
              {!lockedBranch && <option value="">كل الفروع</option>}
              {(lockedBranch ? branches : activeBranches).map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <button type="button" className="tg" onClick={toggle} aria-label="الوضع الليلي أو النهاري">
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
            <div className="chip">
              <i>{name.charAt(0)}</i>
              <span>
                {name}
                <small>المالك</small>
              </span>
            </div>
          </div>
        </header>

        {lockedBranch && (
          <div className="card" role="status" style={{ margin: '0 0 12px', padding: '10px 14px' }}>
            لديك وردية مفتوحة على <b>{lockedBranch.name}</b> — أغلقها أولاً لتغيير الفرع.{' '}
            <NavLink to="/shifts">إغلاق الوردية</NavLink>
          </div>
        )}

        {backupStale && (
          <div className="card" role="status" style={{ margin: '0 0 12px', padding: '10px 14px' }}>
            {backupDays === null
              ? 'لم تأخذ نسخة احتياطية من هذا الجهاز بعد.'
              : `آخر نسخة احتياطية من هذا الجهاز منذ ${backupDays} يومًا.`}{' '}
            <NavLink to="/backup">خذ نسخة الآن</NavLink>
          </div>
        )}

        <Outlet />
      </main>
    </div>
  )
}

export default function Layout() {
  return (
    <BranchProvider>
      <Shell />
    </BranchProvider>
  )
}
