import { createContext } from 'react'
import type { Session } from '@supabase/supabase-js'

export type Role = 'owner' | 'manager' | 'seller'

export type Membership = {
  id: string
  org_id: string
  branch_id: string | null
  role: Role
  display_name: string | null
}

// loading: جارٍ التحقق | signed_out: غير مسجّل | signed_in: عضوية مؤكَّدة | error: تعذّر التحقق
export type AuthStatus = 'loading' | 'signed_out' | 'signed_in' | 'error'

export type AuthState = {
  status: AuthStatus
  session: Session | null
  membership: Membership | null
  isOwner: boolean
  notice: string | null
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: (reason?: string) => Promise<void>
  retry: () => void
}

export const AuthContext = createContext<AuthState | null>(null)
