export type Branch = {
  id: string
  name: string
  address: string | null
  is_active: boolean
}

export type Seller = {
  id: string
  branch_id: string | null
  role: 'seller' | 'manager'
  display_name: string
  is_active: boolean
}

export type Device = {
  id: string
  branch_id: string
  name: string
  last_seen: string | null
  is_revoked: boolean
}

export type Shift = {
  id: string
  org_id: string
  branch_id: string
  seller_user_id: string
  opened_at: string
  closed_at: string | null
  opening_cash: number
  expected_cash: number | null
  counted_cash: number | null
  note: string | null
}

export type ShiftReport = {
  shift_id: string
  branch_id: string
  opened_at: string
  closed_at: string | null
  opening_cash: number
  counted_cash: number | null
  sales_count: number
  gross: number
  discount: number
  net: number
  by_payment: Record<string, { amount: number; count: number }>
  expected_cash: number
  diff: number | null
}
