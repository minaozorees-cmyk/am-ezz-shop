import { useAuth } from '../auth/useAuth'
import Layout from './Layout'
import { AutoSync } from './AutoSync'
import SellerShell from './SellerShell'

// المالك: القائمة الكاملة. البائع/المدير: شريط بسيط (نقطة البيع + فواتيري).
export default function AppShell() {
  const { membership } = useAuth()
  const isStaff = membership?.role === 'seller' || membership?.role === 'manager'
  return (
    <>
      <AutoSync />
      {isStaff ? <SellerShell /> : <Layout />}
    </>
  )
}
