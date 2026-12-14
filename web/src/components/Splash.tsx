export function Splash({ text = 'جارٍ التحميل…' }: { text?: string }) {
  return (
    <div className="center-screen" role="status" aria-live="polite">
      <div className="spinner" />
      <p className="muted">{text}</p>
    </div>
  )
}
