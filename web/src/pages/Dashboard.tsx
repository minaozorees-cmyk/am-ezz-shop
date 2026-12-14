import { useAuth } from '../auth/useAuth'

// صفحة مؤقتة. الأقسام القادمة تُضاف هنا كروابط ثم كمسارات في App.tsx.
const upcoming = ['الفروع', 'البائعون والأجهزة', 'الأصناف والصور', 'المخزون', 'التقارير']

export default function Dashboard() {
  const { membership, session, signOut } = useAuth()
  const name = membership?.display_name || session?.user.email || 'المالك'

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <p className="muted small">مرحبًا</p>
          <h1>{name}</h1>
        </div>
        <button className="btn btn-ghost" onClick={signOut}>خروج</button>
      </header>

      <section className="card">
        <p><span className="badge">{membership?.role}</span> تم التحقق من صلاحيتك بنجاح ✅</p>
      </section>

      <h2>قريبًا</h2>
      <ul className="grid">
        {upcoming.map((t) => (
          <li key={t} className="tile disabled">{t}</li>
        ))}
      </ul>
    </div>
  )
}
