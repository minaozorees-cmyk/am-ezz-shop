import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from './routes/RequireAuth'
import { RequireOwner } from './routes/RequireOwner'
import AppShell from './components/AppShell'
import { useAuth } from './auth/useAuth'
import Login from './pages/Login'
import PinLogin from './pages/PinLogin'
import LinkDevice from './pages/LinkDevice'
import POS from './pages/POS'
import MyInvoices from './pages/MyInvoices'
import Invoices from './pages/Invoices'
import Expenses from './pages/Expenses'
import Accounts from './pages/Accounts'
import Dashboard from './pages/Dashboard'
import Branches from './pages/Branches'
import Sellers from './pages/Sellers'
import Products from './pages/Products'
import Inventory from './pages/Inventory'
import Purchases from './pages/Purchases'
import Shift from './pages/Shift'
import Shifts from './pages/Shifts'
import Reports from './pages/Reports'
import Backup from './pages/Backup'

// أي مسار غير معروف: المالك للوحة التحكم، والبائع/المدير لنقطة البيع
function HomeRedirect() {
  const { isOwner } = useAuth()
  return <Navigate to={isOwner ? '/dashboard' : '/pos'} replace />
}

// المالك يرى كل الفواتير، والبائع/المدير فواتير اليوم
function InvoicesRoute() {
  const { isOwner } = useAuth()
  return isOwner ? <Invoices /> : <MyInvoices />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/pin" element={<PinLogin />} />
      <Route path="/link" element={<LinkDevice />} />

      {/* كل ما بداخل RequireAuth لأعضاء فعّالين فقط (مالك/مدير/بائع) */}
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route path="/pos" element={<POS />} />
          <Route path="/invoices" element={<InvoicesRoute />} />
          <Route path="/shift" element={<Shift />} />

          {/* المالك فقط */}
          <Route element={<RequireOwner />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/branches" element={<Branches />} />
            <Route path="/sellers" element={<Sellers />} />
            <Route path="/products" element={<Products />} />
            <Route path="/inventory" element={<Inventory />} />
            <Route path="/purchases" element={<Purchases />} />
            <Route path="/expenses" element={<Expenses />} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/shifts" element={<Shifts />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/backup" element={<Backup />} />
          </Route>
        </Route>
        <Route path="*" element={<HomeRedirect />} />
      </Route>
    </Routes>
  )
}
