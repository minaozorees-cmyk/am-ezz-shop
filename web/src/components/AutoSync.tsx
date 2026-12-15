import { useEffect } from 'react'
import { useAuth } from '../auth/useAuth'
import { syncPending } from '../lib/offline'
import { useToast } from '../toast/ToastContext'

// مزامنة صامتة: عند الدخول، ورجوع النت، وكل 30 ثانية
export function AutoSync() {
  const { session } = useAuth()
  const toast = useToast()
  const userId = session?.user.id

  useEffect(() => {
    if (!userId) return
    const run = async () => {
      if (!navigator.onLine || document.hidden) return
      try {
        const r = await syncPending(userId)
        if (r.done.length) toast(`تمت مزامنة ${r.done.length} فاتورة`)
        if (r.failed) toast(`تعذّرت مزامنة ${r.failed} فاتورة — راجع قائمة المعلّقة`)
      } catch { /* المحاولة القادمة */ }
    }
    void run()
    const t = window.setInterval(() => void run(), 30000)
    window.addEventListener('online', run)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('online', run)
    }
  }, [userId, toast])

  return null
}
