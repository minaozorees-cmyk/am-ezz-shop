import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { supabase } from '../lib/supabase'
import { useBranch } from '../branch/BranchContext'
import { createSeller } from '../lib/createSeller'
import { setDeviceRevoked, setMaxDiscount, setMemberActive, setPin, startDeviceLink } from '../lib/adminApi'
import type { Device, Seller } from '../lib/types'
import { PageHeader } from '../components/PageHeader'
import { Splash } from '../components/Splash'
import { Modal } from '../components/Modal'

const roleLabel: Record<Seller['role'], string> = { seller: 'بائع', manager: 'مدير فرع' }
const PIN_RE = /^\d{4,8}$/

function fmtSeen(v: string | null) {
  if (!v) return 'لم يتصل بعد'
  return new Date(v).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
}

type LinkState = { code: string; expiresAt: number } | null

export default function Sellers() {
  const { membership } = useAuth()
  const orgId = membership?.org_id
  const { branches, loading: bLoading, error: bError } = useBranch()

  const [sellers, setSellers] = useState<Seller[]>([])
  const [devices, setDevices] = useState<Device[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)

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

  // ---------- إضافة بائع ----------
  const [open, setOpen] = useState(false)
  const [displayName, setDisplayName] = useState('')
  const [branchId, setBranchId] = useState('')
  const [role, setRole] = useState<Seller['role']>('seller')
  const [pin, setPinValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [formMsg, setFormMsg] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (displayName.trim().length < 2) return setFormMsg('اكتب اسم البائع.')
    if (!branchId) return setFormMsg('اختر الفرع.')
    if (!PIN_RE.test(pin)) return setFormMsg('الرقم السري من 4 إلى 8 أرقام.')
    setBusy(true)
    setFormMsg(null)
    const res = await createSeller({ displayName: displayName.trim(), branchId, role, pin })
    setBusy(false)
    if (res.ok) {
      setOpen(false)
      setDisplayName('')
      setPinValue('')
      setFlash('تمت إضافة البائع. اربط جهازًا له ثم يدخل بالرقم السري.')
      void load()
    } else {
      setFormMsg(res.message)
    }
  }

  // ---------- تغيير PIN ----------
  const [pinFor, setPinFor] = useState<Seller | null>(null)
  const [newPin, setNewPin] = useState('')
  const [pinMsg, setPinMsg] = useState<string | null>(null)
  const [pinBusy, setPinBusy] = useState(false)

  async function submitPin(e: FormEvent) {
    e.preventDefault()
    if (!pinFor || pinBusy) return
    if (!PIN_RE.test(newPin)) return setPinMsg('الرقم السري من 4 إلى 8 أرقام.')
    setPinBusy(true)
    setPinMsg(null)
    const r = await setPin(pinFor.id, newPin)
    setPinBusy(false)
    if (r.ok) {
      setPinFor(null)
      setNewPin('')
      setFlash('تم تغيير الرقم السري.')
    } else setPinMsg(r.message)
  }

  // ---------- تفعيل/إيقاف + إلغاء الجهاز ----------
  async function toggleSeller(s: Seller) {
    setActionMsg(null)
    const r = await setMemberActive(s.id, !s.is_active)
    if (r.ok) void load()
    else setActionMsg(r.message)
  }
  async function toggleDevice(d: Device) {
    setActionMsg(null)
    if (!d.is_revoked && !window.confirm('إلغاء الجهاز يوقف أي بائع مسجّل عليه فورًا. متابعة؟')) return
    const r = await setDeviceRevoked(d.id, !d.is_revoked)
    if (r.ok) void load()
    else setActionMsg(r.message)
  }

  // ---------- ربط جهاز ----------
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkBranch, setLinkBranch] = useState('')
  const [link, setLink] = useState<LinkState>(null)
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkMsg, setLinkMsg] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!link) return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [link])

  async function genCode() {
    if (!linkBranch || linkBusy) return
    setLinkBusy(true)
    setLinkMsg(null)
    const r = await startDeviceLink(linkBranch)
    setLinkBusy(false)
    if (r.ok) {
      setNow(Date.now())
      setLink({ code: r.code, expiresAt: new Date(r.expiresAt).getTime() })
    } else setLinkMsg(r.message)
  }
  function closeLink() {
    setLinkOpen(false)
    setLink(null)
    setLinkMsg(null)
    void load()
  }
  const left = link ? Math.max(0, Math.floor((link.expiresAt - now) / 1000)) : 0

  // ---------- سقف الخصم ----------
  const [maxDisc, setMaxDisc] = useState('30')
  const [discMsg, setDiscMsg] = useState<string | null>(null)
  useEffect(() => {
    if (!orgId) return
    supabase
      .from('organizations')
      .select('settings')
      .eq('id', orgId)
      .maybeSingle()
      .then(({ data }) => {
        const v = (data?.settings as { max_discount_pct?: number } | null)?.max_discount_pct
        if (typeof v === 'number') setMaxDisc(String(v))
      })
  }, [orgId])

  async function saveDisc() {
    if (!orgId) return
    const n = Number(maxDisc)
    if (!Number.isFinite(n) || n < 0 || n > 100) return setDiscMsg('اكتب نسبة من 0 إلى 100.')
    const r = await setMaxDiscount(orgId, n)
    setDiscMsg(r.ok ? 'تم حفظ الحد الأقصى للخصم.' : r.message)
  }

  const pageLoading = loading || bLoading
  const pageError = error ?? bError

  return (
    <div className="page">
      <PageHeader
        title="البائعون والأجهزة"
        action={
          <div className="row">
            <button className="btn btn-sm btn-ghost" onClick={() => { setLinkOpen(true); setLinkBranch(activeBranches.length === 1 ? activeBranches[0].id : '') }}>
              ربط جهاز
            </button>
            <button className="btn btn-sm" onClick={() => setOpen((v) => !v)}>
              {open ? 'إلغاء' : '+ إضافة بائع'}
            </button>
          </div>
        }
      />

      {flash && <p className="notice" role="status">{flash}</p>}
      {actionMsg && <p className="alert" role="alert">{actionMsg}</p>}

      {open && (
        <form className="card form" onSubmit={onSubmit} noValidate>
          {activeBranches.length === 0 ? (
            <p className="muted">أضف فرعًا أولًا من صفحة <Link to="/branches" className="inline">الفروع</Link>.</p>
          ) : (
            <>
              <label htmlFor="sname">اسم البائع</label>
              <input id="sname" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} />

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

              <label htmlFor="spin">الرقم السري (4 إلى 8 أرقام)</label>
              <input
                id="spin"
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                value={pin}
                onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))}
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
                  <div className="acts">
                    <span className={s.is_active ? 'pill' : 'pill off'}>{s.is_active ? 'نشط' : 'متوقف'}</span>
                    <button className="btn btn-sm btn-ghost" onClick={() => { setPinFor(s); setNewPin(''); setPinMsg(null) }}>تغيير PIN</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => void toggleSeller(s)}>
                      {s.is_active ? 'إيقاف' : 'تفعيل'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h2>الأجهزة</h2>
          {devices.length === 0 ? (
            <p className="muted">لا توجد أجهزة مربوطة بعد. اضغط «ربط جهاز» لتوليد كود.</p>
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
                  <div className="acts">
                    <span className={d.is_revoked ? 'pill off' : 'pill'}>{d.is_revoked ? 'ملغى' : 'مفعّل'}</span>
                    <button className="btn btn-sm btn-ghost" onClick={() => void toggleDevice(d)}>
                      {d.is_revoked ? 'استعادة' : 'إلغاء'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h2>سقف الخصم للبائعين</h2>
          <div className="card form">
            <label htmlFor="maxdisc">أقصى خصم مسموح للبائع (% من إجمالي الفاتورة)</label>
            <input id="maxdisc" dir="ltr" inputMode="decimal" value={maxDisc} onChange={(e) => setMaxDisc(e.target.value)} />
            <p className="muted small">المالك غير مقيَّد بهذا الحد.</p>
            {discMsg && <p className="notice" role="status">{discMsg}</p>}
            <button className="btn btn-sm" onClick={() => void saveDisc()}>حفظ</button>
          </div>
        </>
      )}

      {pinFor && (
        <Modal onClose={() => setPinFor(null)}>
          <form className="form" onSubmit={submitPin} noValidate>
            <h3>تغيير الرقم السري</h3>
            <p className="muted small">{pinFor.display_name}</p>
            <label htmlFor="npin">الرقم السري الجديد (4 إلى 8 أرقام)</label>
            <input
              id="npin"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              autoFocus
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            />
            {pinMsg && <p className="alert" role="alert">{pinMsg}</p>}
            <div className="row">
              <button className="btn" type="submit" disabled={pinBusy}>{pinBusy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
              <button className="btn btn-ghost" type="button" onClick={() => setPinFor(null)}>إلغاء</button>
            </div>
          </form>
        </Modal>
      )}

      {linkOpen && (
        <Modal onClose={closeLink}>
          <div className="form">
            <h3>ربط جهاز جديد</h3>
            {!link ? (
              <>
                <label htmlFor="lbranch">فرع الجهاز</label>
                <select id="lbranch" value={linkBranch} onChange={(e) => setLinkBranch(e.target.value)}>
                  <option value="">اختر الفرع</option>
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                {linkMsg && <p className="alert" role="alert">{linkMsg}</p>}
                <button className="btn" onClick={() => void genCode()} disabled={!linkBranch || linkBusy}>
                  {linkBusy ? 'جارٍ التوليد…' : 'توليد كود الربط'}
                </button>
              </>
            ) : (
              <>
                <p className="muted small">افتح التطبيق على الجهاز الجديد واختر «ربط الجهاز» ثم اكتب الكود:</p>
                <p className="linkcode" dir="ltr">{link.code.slice(0, 4)}-{link.code.slice(4)}</p>
                <p className={left > 0 ? 'muted small' : 'alert'}>
                  {left > 0
                    ? `صالح لمدة ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} ويُستخدم مرة واحدة.`
                    : 'انتهت صلاحية الكود. ولّد كودًا جديدًا.'}
                </p>
                {left === 0 && <button className="btn btn-sm" onClick={() => setLink(null)}>كود جديد</button>}
              </>
            )}
            <button className="btn btn-ghost" onClick={closeLink}>إغلاق</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
