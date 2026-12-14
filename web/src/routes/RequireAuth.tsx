import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { Splash } from '../components/Splash'
import { getDevice } from '../lib/device'

// حارس كل الصفحات الداخلية: أي عضو فعّال (مالك/مدير/بائع).
// غير المسجّل: جهاز مربوط → شاشة PIN، وإلا دخول المالك.
export function RequireAuth() {
  const { status, membership, notice, retry, signOut } = useAuth()

  if (status === 'loading') return <Splash text="جارٍ التحقق من الصلاحية…" />

  if (status === 'error') {
    return (
      <div className="center-screen">
        <p className="alert" role="alert">{notice}</p>
        <div className="row">
          <button className="btn" onClick={retry}>إعادة المحاولة</button>
          <button className="btn btn-ghost" onClick={() => void signOut()}>تسجيل الخروج</button>
        </div>
      </div>
    )
  }

  if (status !== 'signed_in' || !membership) {
    return <Navigate to={getDevice() ? '/pin' : '/login'} replace />
  }
  return <Outlet />
}
