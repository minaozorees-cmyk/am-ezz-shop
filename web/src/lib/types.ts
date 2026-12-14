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
