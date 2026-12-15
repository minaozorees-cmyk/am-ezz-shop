import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { BranchProvider } from '../branch/BranchProvider'
import { useBranch } from '../branch/BranchContext'
import { useTheme } from '../theme/ThemeContext'
import { Icon, Logo } from '../lib/icons'
import { BUILD } from '../lib/build'
import Layout from './Layout'

function Shell() {
  const { membership, signOut } = useAuth()
  const { theme, toggle } = useTheme()
  const { branches, branchId } = useBranch()
  const name = membership?.display_name || 'بائع'
  const branchName = branches.find((b) => b.id === branchId)?.name
  const roleText = membership?.role === 'manager' ? 'مدير فرع' : 'بائع'

  return (
    <div className="sx">
      <header className="sx-top">
        <div className="sx-id">
          <span className="lm sm"><Logo /></span>
          <div>
            <b>{name}</b>
            <small>{roleText}{branchName ? ` · ${branchName}` : ''} · {BUILD}</small>
          </div>
        </div>
        <nav className="sx-nav" aria-label="التنقل">
          <NavLink to="/pos" className={({ isActive }) => 'sx-tab' + (isActive ? ' on' : '')}>نقطة البيع</NavLink>
          <NavLink to="/invoices" className={({ isActive }) => 'sx-tab' + (isActive ? ' on' : '')}>فواتيري</NavLink>
          <NavLink to="/shift" className={({ isActive }) => 'sx-tab' + (isActive ? ' on' : '')}>الوردية</NavLink>
        </nav>
        <div className="sx-act">
          <button type="button" className="tg" onClick={toggle} aria-label="الوضع الليلي أو النهاري">
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void signOut()}>خروج</button>
        </div>
      </header>
      <main className="sx-main">
        <Outlet />
      </main>
    </div>
  )
}

export default function SellerShell() {
  const { isOwner } = useAuth()
  // حماية إضافية: المالك لا يرى واجهة البائع أبداً
  if (isOwner) return <Layout />
  return (
    <BranchProvider>
      <Shell />
    </BranchProvider>
  )
}
