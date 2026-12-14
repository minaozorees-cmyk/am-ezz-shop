import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'

// صفحات المالك فقط (داخل RequireAuth). غيره يرجع لنقطة البيع.
export function RequireOwner() {
  const { isOwner } = useAuth()
  return isOwner ? <Outlet /> : <Navigate to="/pos" replace />
}
