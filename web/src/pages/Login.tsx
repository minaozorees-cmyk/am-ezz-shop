import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'

export default function Login() {
  const { status, notice, signIn } = useAuth()
  const [email, setEmail] = useState(import.meta.env.VITE_OWNER_EMAIL ?? '')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (status === 'signed_in') return <Navigate to="/dashboard" replace />

  const checking = status === 'loading' // جارٍ التحقق من الجلسة/الصلاحية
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
    <main className="login">
      <img className="logo" src={`${import.meta.env.BASE_URL}pwa-192x192.png`} alt="" width={84} height={84} />
      <h1>عم عز</h1>
      <p className="muted">تسجيل دخول المالك</p>

      <form className="card" onSubmit={onSubmit} noValidate>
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

        <button className="btn" type="submit" disabled={busy || checking || !email || !password}>
          {busy ? 'جارٍ الدخول…' : checking ? 'جارٍ التحقق…' : 'دخول'}
        </button>
      </form>
    </main>
  )
}
