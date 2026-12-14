import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { supabase } from '../lib/supabase'
import { useBranch } from '../branch/BranchContext'
import { PageHeader } from '../components/PageHeader'
import { Splash } from '../components/Splash'

function createBranchError(err: { code?: string; message: string }): string {
  if (err.code === '23505') return 'يوجد فرع بنفس الاسم بالفعل.'
  if (err.code === '42501') return 'غير مصرّح لك بإضافة فروع.'
  if (err.code === '22023') return 'الفرع المنسوخ منه غير صالح.'
  return 'تعذّرت إضافة الفرع، حاول مرة أخرى.'
}

export default function Branches() {
  const { membership } = useAuth()
  const orgId = membership?.org_id
  const { branches, loading, error, reload } = useBranch()

  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [copyFrom, setCopyFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!orgId || busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setFormError('اكتب اسم الفرع.')
      return
    }
    setBusy(true)
    setFormError(null)
    const { error: rpcError } = await supabase.rpc('create_branch', {
      p_org: orgId,
      p_name: trimmed,
      p_address: address.trim() || null,
      p_copy_from: copyFrom || null,
    })
    setBusy(false)
    if (rpcError) {
      setFormError(createBranchError(rpcError))
      return
    }
    setName('')
    setAddress('')
    setCopyFrom('')
    setOpen(false)
    setDone(`تمت إضافة الفرع «${trimmed}».`)
    reload()
  }

  return (
    <div className="page">
      <PageHeader
        title="الفروع"
        action={
          <button className="btn btn-sm" onClick={() => { setOpen((v) => !v); setDone(null) }}>
            {open ? 'إلغاء' : '+ إضافة فرع جديد'}
          </button>
        }
      />

      {done && <p className="notice" role="status">{done}</p>}

      {open && (
        <form className="card form" onSubmit={onSubmit} noValidate>
          <label htmlFor="bname">اسم الفرع</label>
          <input id="bname" value={name} onChange={(e) => setName(e.target.value)} required />

          <label htmlFor="baddr">العنوان (اختياري)</label>
          <input id="baddr" value={address} onChange={(e) => setAddress(e.target.value)} />

          {branches.length > 0 && (
            <>
              <label htmlFor="bcopy">نسخ الأسعار من فرع (اختياري)</label>
              <select id="bcopy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                <option value="">بدون نسخ</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </>
          )}

          {formError && <p className="alert" role="alert">{formError}</p>}
          <button className="btn" type="submit" disabled={busy || !name.trim()}>
            {busy ? 'جارٍ الإضافة…' : 'حفظ الفرع'}
          </button>
        </form>
      )}

      {loading ? (
        <Splash />
      ) : error ? (
        <div className="center-box">
          <p className="alert" role="alert">{error}</p>
          <button className="btn btn-ghost" onClick={reload}>إعادة المحاولة</button>
        </div>
      ) : branches.length === 0 ? (
        <p className="muted">لا توجد فروع بعد. أضف أول فرع.</p>
      ) : (
        <ul className="list">
          {branches.map((b) => (
            <li key={b.id} className="item">
              <div>
                <p className="title">{b.name}</p>
                {b.address && <p className="muted small">{b.address}</p>}
              </div>
              <span className={b.is_active ? 'pill' : 'pill off'}>{b.is_active ? 'نشط' : 'متوقف'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
