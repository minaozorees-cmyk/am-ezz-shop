import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

type State = { details: string | null }

// يمسك أي خطأ أثناء الـ render ويعرضه بدل الشاشة البيضاء
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { details: null }

  static getDerivedStateFromError(error: unknown): State {
    const e = error instanceof Error ? error : new Error(String(error))
    return { details: `${e.message}\n\n${e.stack ?? ''}` }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (this.state.details === null) return this.props.children
    return (
      <div style={{ padding: 16, background: '#fff', color: '#b91c1c', minHeight: '100vh' }}>
        <p>حصل خطأ في التطبيق. صوّر الشاشة دي وابعتها.</p>
        <pre dir="ltr" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', textAlign: 'left', fontSize: 13 }}>
          {this.state.details}
        </pre>
        <button type="button" onClick={() => window.location.reload()}>إعادة التحميل</button>
      </div>
    )
  }
}
