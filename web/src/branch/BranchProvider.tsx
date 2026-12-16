import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../auth/useAuth'
import { useBranches } from '../lib/useBranches'
import { useOpenShift } from '../lib/useOpenShift'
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
  const { membership, session, isOwner } = useAuth()
  const { branches, loading, error, reload } = useBranches(membership?.org_id)
  const [stored, setStored] = useState<string | null>(readStored)

  // قفل الفرع: المالك الذي لديه وردية مفتوحة يبقى على فرعها حتى يغلقها
  const { shift, reload: reloadLock } = useOpenShift(isOwner ? session?.user.id : undefined)
  const lockedBranch = useMemo(
    () => (isOwner && shift ? branches.find((b) => b.id === shift.branch_id) ?? null : null),
    [isOwner, shift, branches],
  )

  const activeBranches = useMemo(() => branches.filter((b) => b.is_active), [branches])

  // الفرع الفعّال: المحفوظ لو ما زال موجوداً ونشطاً، وإلا الفرع الوحيد النشط، وإلا الكل
  const branchId = useMemo(() => {
    if (lockedBranch) return lockedBranch.id
    if (stored && activeBranches.some((b) => b.id === stored)) return stored
    return activeBranches.length === 1 ? activeBranches[0].id : null
  }, [lockedBranch, stored, activeBranches])

  const setBranchId = useCallback((id: string | null) => {
    if (lockedBranch) return // مقفول أثناء الوردية
    setStored(id)
    try {
      if (id) localStorage.setItem(KEY, id)
      else localStorage.removeItem(KEY)
    } catch {
      /* تجاهل */
    }
  }, [lockedBranch])

  const value = useMemo(
    () => ({ branches, activeBranches, branchId, setBranchId, loading, error, reload, lockedBranch, reloadLock }),
    [branches, activeBranches, branchId, setBranchId, loading, error, reload, lockedBranch, reloadLock],
  )
  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>
}
