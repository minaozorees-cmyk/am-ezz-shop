import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { supabase } from '../lib/supabase'
import { useBranch } from '../branch/BranchContext'
import { createSeller } from '../lib/createSeller'
import type { Device, Seller } from '../lib/types'
import { PageHeader } from '../components/PageHeader'
import { Splash } from '../components/Splash'

const roleLabel: Record<Seller['role'], string> = { seller: 'بائع', manager: 'مدير فرع' }

function fmtSeen(v: string | null) {
  if (!v) return 'لم يتصل بعد'
  return new Date(v).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
}

export default function Sellers() {
  const { membership } = useAuth()
  const orgId = membership?.org_id
  const { branches, loading: bLoading, error: bError } = useBranch()

  const [sellers, setSellers] = useState<Seller[]>([])
  const [devices, setDevices] = useState<Device[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    // أعمدة محددة فقط (pin_hash محجوب أصلاً). بدون select('*').
    const [m, d] = await Promise.all([
      supabase
        .from('memberships')
        .select('id, branch_id, role, display_name, is_active')
        .eq('org_id', orgId)
        .in('role', ['seller', 'manager'])
        .order('created_at', { ascending: true }),
      supabase
        .from('devices')
        .select('id, branch_id, name, last_seen, is_revoked')
        .eq('org_id', orgId)
        .order('created_at', { ascending: true }),
    ])
    if (m.error || d.error) {
      setError('تعذّر تحميل البيانات. تأكد من الاتصال ثم أعد المحاولة.')
    } else {
      setError(null)
      setSellers((m.data ?? []) as Seller[])
      setDevices((d.data ?? []) as Device[])
    }
    setLoading(false)
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  const branchName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const activeBranches = branches.filter((b) => b.is_active)

  // نموذج إضافة بائع (واجهة مؤقتة)
  const [open, setOpen] = useState(false)
  const [displayName, setDisplayName] = useState('')
  const [branchId, setBranchId] = useState('')
  const [role, setRole] = useState<Seller['role']>('seller')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [formMsg, setFormMsg] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!displayName.trim()) return setFormMsg('اكتب اسم البائع.')
    if (!branchId) return setFormMsg('اختر الفرع.')
    if (!/^\d{4,6}$/.test(pin)) return setFormMsg('الرقم السري من 4 إلى 6 أرقام.')
    setBusy(true)
    setFormMsg(null)
    const res = await createSeller({ displayName: displayName.trim(), branchId, role, pin })
    setBusy(false)
    if (res.ok) {
      setOpen(false)
      setDisplayName('')
      setPin('')
      void load()
    } else {
      setFormMsg(res.message)
    }
  }

  const pageLoading = loading || bLoading
  const pageError = error ?? bError

  return (
    <div className="page">
      <PageHeader
        title="البائعون والأجهزة"
        action={
          <button className="btn btn-sm" onClick={() => setOpen((v) => !v)}>
            {open ? 'إلغاء' : '+ إضافة بائع'}
          </button>
        }
      />

      {open && (
        <form className="card form" onSubmit={onSubmit} noValidate>
          {activeBranches.length === 0 ? (
            <p className="muted">أضف فرعًا أولًا من صفحة <Link to="/branches" className="inline">الفروع</Link>.</p>
          ) : (
            <>
              <label htmlFor="sname">اسم البائع</label>
              <input id="sname" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />

              <label htmlFor="sbranch">الفرع</label>
              <select id="sbranch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">اختر الفرع</option>
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>

              <label htmlFor="srole">الدور</label>
              <select id="srole" value={role} onChange={(e) => setRole(e.target.value as Seller['role'])}>
                <option value="seller">بائع</option>
                <option value="manager">مدير فرع</option>
              </select>

              <label htmlFor="spin">الرقم السري (PIN)</label>
              <input
                id="spin"
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              />

              {formMsg && <p className="alert" role="alert">{formMsg}</p>}
              <button className="btn" type="submit" disabled={busy}>
                {busy ? 'جارٍ الحفظ…' : 'حفظ البائع'}
              </button>
            </>
          )}
        </form>
      )}

      {pageLoading ? (
        <Splash />
      ) : pageError ? (
        <div className="center-box">
          <p className="alert" role="alert">{pageError}</p>
          <button className="btn btn-ghost" onClick={() => void load()}>إعادة المحاولة</button>
        </div>
      ) : (
        <>
          <h2>البائعون والمديرون</h2>
          {sellers.length === 0 ? (
            <p className="muted">لا يوجد بائعون بعد.</p>
          ) : (
            <ul className="list">
              {sellers.map((s) => (
                <li key={s.id} className="item">
                  <div>
                    <p className="title">{s.display_name || 'بدون اسم'}</p>
                    <p className="muted small">
                      {roleLabel[s.role]} · {(s.branch_id && branchName.get(s.branch_id)) || 'بدون فرع'}
                    </p>
                  </div>
                  <span className={s.is_active ? 'pill' : 'pill off'}>{s.is_active ? 'نشط' : 'متوقف'}</span>
                </li>
              ))}
            </ul>
          )}

          <h2>الأجهزة</h2>
          {devices.length === 0 ? (
            <p className="muted">لا توجد أجهزة مربوطة بعد.</p>
          ) : (
            <ul className="list">
              {devices.map((d) => (
                <li key={d.id} className="item">
                  <div>
                    <p className="title">{d.name || 'جهاز بدون اسم'}</p>
                    <p className="muted small">
                      {branchName.get(d.branch_id) ?? '—'} · آخر ظهور: {fmtSeen(d.last_seen)}
                    </p>
                  </div>
                  <span className={d.is_revoked ? 'pill off' : 'pill'}>{d.is_revoked ? 'ملغى' : 'مفعّل'}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
