import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

// نافذة منبثقة بنفس تصميم #modal في v8. تُرسم خارج #root ليعمل أمر الطباعة.
export function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div id="modal" className="on" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="box" role="dialog" aria-modal="true">{children}</div>
    </div>,
    document.body,
  )
}
