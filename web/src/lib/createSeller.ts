import { callFn, fnMessage } from './fn'

export type NewSeller = {
  displayName: string
  branchId: string
  role: 'seller' | 'manager'
  pin: string
}

export type CreateSellerResult = { ok: true } | { ok: false; message: string }

export async function createSeller(input: NewSeller): Promise<CreateSellerResult> {
  const r = await callFn('create-seller', input)
  return r.ok ? { ok: true } : { ok: false, message: fnMessage(r.error, r.detail) }
}
