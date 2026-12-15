import { useEffect, useState } from 'react'
import { deleteFailed, listPending, resetSale, syncPending, QUEUE_EVENT, type PendingSale } from '../lib/offline'
import { f } from '../lib/format'
import { useToast } from '../toast/ToastContext'

// شارة الفواتير المعلّقة (تُفتح بالضغط). open=true تعرض القائمة دائماً (صفحة الفواتير)
export function PendingBar({ userId, open: always = false }: { userId: string; open?: boolean }) {
  const toast = useToast()
  const [rows, setRows] = useState<PendingSale[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const load = () => void listPending(userId).then(setRows).catch(() => {})
    const net = () => setOnline(navigator.onLine)
    load()
    window.addEventListener(QUEUE_EVENT, load)
    window.addEventListener('online', net)
    window.addEventListener('offline', net)
    return () => {
      window.removeEventListener(QUEUE_EVENT, load)
      window.removeEventListener('online', net)
      window.removeEventListener('offline', net)
    }
  }, [userId])

  const run = async (id?: string) => {
    setBusy(true)
    try {
      if (id) await resetSale(id)
      const r = await syncPending(userId, id)
      if (r.done.length) toast(`تمت مزامنة ${r.done.length} فاتورة: ${r.done.join('، ')}`)
      if (r.errors) toast(`تعذّرت مزامنة ${r.errors} فاتورة — راجع السبب في القائمة`)
      else if (r.offline) toast('لا يوجد اتصال. الفواتير محفوظة على الجهاز')
    } catch {
      toast('تعذّرت المزامنة')
    }
    setBusy(false)
  }

  const remove = async (r: PendingSale) => {
    if (!window.confirm(`حذف الفاتورة ${r.tempNo} بمبلغ ${f(r.total)}؟`)) return
    const reason = window.prompt('سيتم حذف الفاتورة نهائياً — لا يمكن استرجاعها. اكتب السبب (اختياري) ثم اضغط موافق للحذف.', '')
    if (reason === null) return
    toast((await deleteFailed(r.id, reason.trim())) ? 'تم حذف الفاتورة' : 'تعذّر الحذف')
  }

  const failed = rows.filter((r) => r.status === 'failed').length
  const waiting = rows.length - failed
  if (online && !rows.length) return null
  const open = always || shown

  return (
    <div className="card" role="status">
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShown(!shown)} aria-expanded={open}>
        {!online && 'النت مقطوع · '}
        {waiting > 0 && <span className="pill">🟡 {waiting} معلّقة</span>}{' '}
        {failed > 0 && <span className="pill off">🔴 {failed} فشلت</span>}
        {!rows.length && 'لا توجد فواتير معلّقة'}
      </button>
      {open && (
        <>
          {rows.map((r) => (
            <div key={r.id} className={r.status === 'failed' ? 'alert' : 'mu small'}>
              <p>
                {r.tempNo} · {new Date(r.payload.sold_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })} · {f(r.total)} · {r.status === 'failed' ? 'فشلت' : 'معلّقة'}
                {r.retryCount > 0 && ` · محاولات: ${r.retryCount}`}
              </p>
              {r.lastError && <p className="small">{r.lastError}</p>}
              {r.status === 'failed' && (
                <>
                  <button className="btn btn-sm g" disabled={busy} onClick={() => void run(r.id)}>إعادة المحاولة</button>
                  <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void remove(r)}>حذف</button>
                </>
              )}
            </div>
          ))}
          {waiting > 0 && <button className="btn btn-sm g" disabled={busy} onClick={() => void run()}>{busy ? 'جارٍ المزامنة…' : 'مزامنة الآن'}</button>}
        </>
      )}
    </div>
  )
}
