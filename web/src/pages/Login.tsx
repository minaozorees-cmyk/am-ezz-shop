import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useTheme } from '../theme/ThemeContext'
import { art } from '../lib/art'
import { Icon, Logo } from '../lib/icons'
import { getDevice } from '../lib/device'
import { BUILD } from '../lib/build'

const FEATURES: [string, string][] = [
  ['pos', 'فواتير سريعة وطباعة فورية'],
  ['up', 'حسابات وأرباح لحظية'],
  ['staff', 'صلاحيات منفصلة للمالك والبائعين'],
]

export default function Login() {
  const { status, notice, signIn, isOwner } = useAuth()
  const { theme, toggle } = useTheme()
  const [email, setEmail] = useState(import.meta.env.VITE_OWNER_EMAIL ?? '')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (status === 'signed_in') return <Navigate to={isOwner ? '/dashboard' : '/pos'} replace />

  const checking = status === 'loading'
  const message = error ?? notice

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy || checking) return
    setBusy(true)
    setError(null)
    const err = await signIn(email, password)
    if (err) setError(err)
    setBusy(false)
  }

  return (
    <div className="lg">
      <div className="hero">
        <div className="lo">
          <span className="lm"><Logo /></span>
          <b>عم عز</b>
        </div>
        <h1>سجق وكبدة وبرجر<br />وحساباتك دائماً مضبوطة</h1>
        <div className="ph">
          {['sausage', 'burger', 'liver'].map((k) => (
            <img key={k} alt="" src={art(k)} />
          ))}
        </div>
        <ul>
          {FEATURES.map(([icon, text]) => (
            <li key={text}><Icon name={icon} />{text}</li>
          ))}
        </ul>
      </div>

      <div className="lw">
        <button type="button" className="tg tl" onClick={toggle} aria-label="الوضع الليلي أو النهاري">
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        <form className="lb" onSubmit={onSubmit} noValidate>
          <h2>أهلاً بك</h2>
          <p className="mu">تسجيل دخول المالك · {BUILD}</p>

          <label htmlFor="email">البريد الإلكتروني</label>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            dir="ltr"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <label htmlFor="password">كلمة المرور</label>
          <div className="pw">
            <input
              id="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              dir="ltr"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="button" className="link" onClick={() => setShow((v) => !v)}>
              {show ? 'إخفاء' : 'إظهار'}
            </button>
          </div>

          {message && <p className="alert" role="alert">{message}</p>}

          <button className="btn big" type="submit" disabled={busy || checking || !email || !password}>
            {busy ? 'جارٍ الدخول…' : checking ? 'جارٍ التحقق…' : 'دخول'}
          </button>
        </form>
        <p className="alt">
          <Link to={getDevice() ? '/pin' : '/link'} className="inline small">
            {getDevice() ? 'دخول البائع بالرقم السري' : 'ربط هذا الجهاز كجهاز بائع'}
          </Link>
        </p>
      </div>
    </div>
  )
}
