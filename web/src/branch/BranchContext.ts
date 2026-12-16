import { createContext, useContext } from 'react'
import type { Branch } from '../lib/types'

export type BranchState = {
  branches: Branch[]
  activeBranches: Branch[]
  /** الفرع المختار؛ null = كل الفروع */
  branchId: string | null
  setBranchId: (id: string | null) => void
  loading: boolean
  error: string | null
  reload: () => void
  /** المالك لديه وردية مفتوحة: الفرع مقفول عليها (null = حر) */
  lockedBranch: Branch | null
  /** يُستدعى بعد فتح أو إغلاق وردية لتحديث القفل */
  reloadLock: () => void
}

export const BranchContext = createContext<BranchState | null>(null)

export function useBranch() {
  const ctx = useContext(BranchContext)
  if (!ctx) throw new Error('useBranch يجب استخدامه داخل BranchProvider')
  return ctx
}
