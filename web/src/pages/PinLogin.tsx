import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useTheme } from '../theme/ThemeContext'
import { supabase } from '../lib/supabase'
import { callFn } from '../lib/fn'
import { clearDevice, getDevice } from '../lib/device'
import { Icon, Logo } from '../lib/icons'

const MAX_PIN = 8
const MIN_PIN = 4

const STATUS_TEXT: Record<string, string> = {
  invalid: 'الرقم السري غير صحيح.',
  locked: 'محاولات كثيرة خاطئة. انتظر 5 دقائق ثم أعد المحاولة.',
  device_revoked: 'هذا الجهاز غير مفعّل أو تم إلغاؤه. اربطه من جديد.',
  network: 'تعذّر الاتصال بالإنترنت. الدخول يحتاج اتصالًا.',
  server_error: 'حدث خطأ في الخادم، حاول مرة أخرى.',
}

type LoginOk = { status: 'ok'; accessToken: string; refreshToken: string }

export default function PinLogin() {
  const { status, notice } = useAuth()
  const { theme, toggle } = useTheme()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revoked, setRevoked] = useState(false)
  const device = getDevice()

  const submit = useCallback(
    async (value: string) => {
      const d = getDevice()
      if (!d || busy || value.length < MIN_PIN) return
      setBusy(true)
      setError(null)
      const r = await callFn<LoginOk>('verify-pin-login', {
        deviceId: d.id,
        deviceSecret: d.secret,
        pin: value,
      })
      if (!r.ok) {
        const key = r.status ?? r.error
        setError(STATUS_TEXT[key] ?? STATUS_TEXT.server_error)
        setRevoked(key === 'device_revoked')
        setPin('')
        setBusy(false)
        return
      }
      const { error: sErr } = await supabase.auth.setSession({
        access_token: r.accessToken,
        refresh_token: r.refreshToken,
      })
      if (sErr) {
        setError(STATUS_TEXT.server_error)
        setPin('')
      }
      setBusy(false)
    },
    [busy],
  )

  const press = useCallback(
    (d: string) => {
      if (busy) return
      setPin((p) => (p.length < MAX_PIN ? p + d : p))
    },
    [busy],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1))
      else if (e.key === 'Enter') void submit(pin)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [press, submit, pin])

  if (status === 'signed_in') return <Navigate to="/pos" replace />
  if (!device) return <Navigate to="/link" replace />

  const message = error ?? notice

  return (
    <div className="pinw">
      <button type="button" className="tg tl" onClick={toggle} aria-label="الوضع الليلي أو النهاري">
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>

      <div className="pinb">
        <span className="lm"><Logo /></span>
        <h2>أدخل الرقم السري</h2>
        {device.name && <p className="mu small">{device.name}</p>}

        <div className="pind" dir="ltr" aria-label={`تم إدخال ${pin.length} أرقام`}>
          {Array.from({ length: MAX_PIN }, (_, i) => (
            <i key={i} className={i < pin.length ? 'on' : ''} />
          ))}
        </div>

        {message && <p className="alert" role="alert">{message}</p>}

        <div className="pink" dir="ltr">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => press(d)} disabled={busy}>{d}</button>
          ))}
          <button type="button" className="aux" onClick={() => setPin('')} disabled={busy} aria-label="مسح">C</button>
          <button type="button" onClick={() => press('0')} disabled={busy}>0</button>
          <button type="button" className="aux" onClick={() => setPin((p) => p.slice(0, -1))} disabled={busy} aria-label="حذف رقم">⌫</button>
        </div>

        <button
          type="button"
          className="btn big"
          onClick={() => void submit(pin)}
          disabled={busy || pin.length < MIN_PIN}
        >
          {busy ? 'جارٍ الدخول…' : 'دخول'}
        </button>

        {revoked && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              clearDevice()
              window.location.hash = '#/link'
            }}
          >
            ربط الجهاز من جديد
          </button>
        )}

        <Link to="/login" className="inline small">دخول المالك</Link>
      </div>
    </div>
  )
}
