import { createContext, useContext } from 'react'

export type ToastState = { toast: (message: string) => void }

export const ToastContext = createContext<ToastState | null>(null)

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast يجب استخدامه داخل ToastProvider')
  return ctx.toast
}
