import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranches } from '../lib/useBranches'
import { BranchContext } from './BranchContext'

const KEY = 'am_branch'

function readStored(): string | null {
  try {
    return localStorage.getItem(KEY) || null
  } catch {
    return null
  }
}

export function BranchProvider({ children }: { children: ReactNode }) {
  const { membership } = useAuth()
  const { branches, loading, error, reload } = useBranches(membership?.org_id)
  const [stored, setStored] = useState<string | null>(readStored)

  const activeBranches = useMemo(() => branches.filter((b) => b.is_active), [branches])

  // الفرع الفعّال: المحفوظ لو ما زال موجوداً ونشطاً، وإلا الفرع الوحيد النشط، وإلا الكل
  const branchId = useMemo(() => {
    if (stored && activeBranches.some((b) => b.id === stored)) return stored
    return activeBranches.length === 1 ? activeBranches[0].id : null
  }, [stored, activeBranches])

  const setBranchId = useCallback((id: string | null) => {
    setStored(id)
    try {
      if (id) localStorage.setItem(KEY, id)
      else localStorage.removeItem(KEY)
    } catch {
      /* تجاهل */
    }
  }, [])

  const value = useMemo(
    () => ({ branches, activeBranches, branchId, setBranchId, loading, error, reload }),
    [branches, activeBranches, branchId, setBranchId, loading, error, reload],
  )
  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>
}
