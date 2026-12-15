import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

// ---------- أنواع نتائج دوال التقارير (phase6_reports.sql) ----------
export type SalesKpis = {
  invoices: number; gross: number; discount: number; net: number; cogs: number
  avg_invoice: number; void_count: number; void_total: number
}
export type SalesDaily = { date: string; invoices: number; gross: number; discount: number; net: number; cogs: number }
export type SalesByPayment = { payment: string; invoices: number; discount: number; net: number }
export type SalesReport = { kpis: SalesKpis; daily: SalesDaily[]; by_payment: SalesByPayment[] }

export type ProductRow = {
  product_id: string | null; name: string; category_id: string | null; category: string | null
  qty: number; gross: number; revenue: number; cogs: number; profit: number; margin: number
}

export type SellerRow = {
  seller_user_id: string; name: string; role: string | null; invoices: number; gross: number
  discount: number; net: number; avg_invoice: number; cogs: number; profit: number
}

export type BranchRow = {
  branch_id: string; name: string; invoices: number; discount: number; net: number; avg_invoice: number
  cogs: number; gross_profit: number; expenses: number; purchases: number; net_profit: number; void_count: number
}

export type Income = {
  sales_count: number; gross: number; discount: number; net: number; cogs: number
  gross_profit: number; expenses: number; purchases: number; net_profit: number
  expenses_by_category: { category: string; amount: number }[]
}
export type FinancialReport = { cur: Income; prev: Income | null }

export type StockItem = {
  branch_id: string; branch: string; kind: 'ingredient' | 'product'; item_id: string | null
  name: string; unit: string | null; qty: number; avg_cost: number; value: number; min_level: number; low: boolean
}
export type StockMove = {
  kind: 'ingredient' | 'product'; item_id: string | null; name: string; unit: string | null
  in_qty: number; out_qty: number; moves: number
}
export type StockReason = { reason: string; in_qty: number; out_qty: number; moves: number }
export type InventoryReport = { items: StockItem[]; movements: StockMove[]; by_reason: StockReason[] }

// PostgREST يرجّع numeric كأرقام JSON داخل jsonb، لكن نحوّل احتياطًا
export const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * يستدعي دالة RPC ويرجع jsonb. args=null يعني «لا تستدعِ» (فترة غير مكتملة مثلاً).
 * النتائج jsonb واحد، فلا ينطبق عليها حدّ الـ 1000 صف في PostgREST.
 */
export function useReport<T>(fn: string, args: Record<string, unknown> | null) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  const key = args ? JSON.stringify(args) : ''

  useEffect(() => {
    if (!key) {
      setData(null)
      setLoading(false)
      return
    }
    let off = false
    setLoading(true)
    setError('')
    void Promise.resolve(supabase.rpc(fn, JSON.parse(key) as Record<string, unknown>)).then(({ data, error }) => {
      if (off) return
      if (error) {
        setData(null)
        setError(error.code === '42501' ? 'غير مصرّح لك بعرض هذا التقرير.' : 'تعذّر تحميل التقرير. تأكد من الاتصال (وأن ملف SQL الخاص بالمرحلة 6 مُنفَّذ) ثم أعد المحاولة.')
      } else {
        setData(data as T)
      }
      setLoading(false)
    })
    return () => {
      off = true
    }
  }, [fn, key, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { data, loading, error, reload }
}
