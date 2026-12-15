import { useEffect, useState } from 'react'
import { listPending, syncPending, QUEUE_EVENT, type PendingSale } from '../lib/offline'
import { f } from '../lib/format'
import { useToast } from '../toast/ToastContext'

export function PendingBar({ userId, onSynced }: { userId: string; onSynced: () => void }) {
  const toast = useToast()
  const [rows, setRows] = useState<PendingSale[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  const [busy, setBusy] = useState(false)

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

  const sync = async () => {
    setBusy(true)
    try {
      const r = await syncPending(userId)
      if (r.done.length) {
        toast(`تمت مزامنة ${r.done.length} فاتورة: ${r.done.join('، ')}`)
        onSynced()
      }
      if (r.failed) toast(`تعذّرت مزامنة ${r.failed} فاتورة`)
      else if (r.offline) toast('لا يوجد اتصال. الفواتير محفوظة على الجهاز')
    } catch {
      toast('تعذّرت المزامنة')
    }
    setBusy(false)
  }

  if (online && !rows.length) return null
  return (
    <div className="card" role="status">
      <b>{online ? '' : 'النت مقطوع · '}{rows.length} فاتورة معلّقة</b>
      {rows.map((r) => (
        <p key={r.id} className={r.status === 'failed' ? 'alert' : 'mu small'}>
          {r.tempNo} · {new Date(r.createdAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })} · {f(r.total)}
          {r.status === 'failed' ? ' · فشلت' : ''}{r.lastError ? ` · ${r.lastError}` : ''}
        </p>
      ))}
      {rows.length > 0 && <button className="btn btn-sm g" disabled={busy} onClick={() => void sync()}>{busy ? 'جارٍ المزامنة…' : 'مزامنة الآن'}</button>}
    </div>
  )
}
