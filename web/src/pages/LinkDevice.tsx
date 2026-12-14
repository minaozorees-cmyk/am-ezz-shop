import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { callFn, fnMessage } from '../lib/fn'
import { saveDevice } from '../lib/device'
import { Logo } from '../lib/icons'

type Registered = { deviceId: string; deviceSecret: string }

function pretty(raw: string) {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c
}

// ربط جهاز جديد بالكود الذي يولّده المالك (صالح 10 دقائق).
export default function LinkDevice() {
  const { status } = useAuth()
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    const r = await callFn<Registered>('register-device', { code, name: name.trim() })
    setBusy(false)
    if (!r.ok) return setError(fnMessage(r.error))
    saveDevice(r.deviceId, r.deviceSecret, name.trim() || null)
    nav('/pin', { replace: true })
  }

  return (
    <div className="pinw">
      <form className="pinb" onSubmit={onSubmit} noValidate>
        <span className="lm"><Logo /></span>
        <h2>ربط هذا الجهاز</h2>
        <p className="mu small">
          اطلب من المالك كود الربط من صفحة «البائعون والأجهزة» ثم اكتبه هنا.
        </p>

        <label htmlFor="lcode">كود الربط</label>
        <input
          id="lcode"
          className="codein"
          dir="ltr"
          autoComplete="off"
          autoCapitalize="characters"
          inputMode="text"
          value={code}
          onChange={(e) => setCode(pretty(e.target.value))}
        />

        <label htmlFor="lname">اسم الجهاز (اختياري)</label>
        <input id="lname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="مثال: كاشير الفرع" />

        {error && <p className="alert" role="alert">{error}</p>}

        <button className="btn big" type="submit" disabled={busy || code.replace('-', '').length !== 8}>
          {busy ? 'جارٍ الربط…' : 'ربط الجهاز'}
        </button>

        <Link to={status === 'signed_in' ? '/' : '/login'} className="inline small">
          {status === 'signed_in' ? 'رجوع' : 'دخول المالك'}
        </Link>
      </form>
    </div>
  )
}
