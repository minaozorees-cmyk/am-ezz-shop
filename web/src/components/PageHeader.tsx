import type { ReactNode } from 'react'

// عنوان الصفحة بنفس شكل h1.t في v8، مع زر إجراء اختياري
export function PageHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <h1 className="t">
      {title}
      {action && <span style={{ display: 'flex', gap: 8 }}>{action}</span>}
    </h1>
  )
}
