import { createContext } from 'react'
import type { Session } from '@supabase/supabase-js'

export type Membership = {
  id: string
  org_id: string
  branch_id: string | null
  role: string
  display_name: string | null
}

// loading: جارٍ التحقق | signed_out: غير مسجّل | signed_in: مالك مؤكَّد | error: تعذّر التحقق
export type AuthStatus = 'loading' | 'signed_out' | 'signed_in' | 'error'

export type AuthState = {
  status: AuthStatus
  session: Session | null
  membership: Membership | null
  notice: string | null
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  retry: () => void
}

export const AuthContext = createContext<AuthState | null>(null)
