import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { cacheGet, cachePut } from './offline'

export type Variant = { id: string; name: string; price: number }

export type CatalogCategory = { id: string; name: string; icon: string | null }

export type CatalogProduct = {
  id: string
  name: string
  categoryId: string | null
  /** سعر العرض: أقل سعر نوع لو للصنف أنواع */
  price: number
  /** سعر الصنف نفسه (بدون نوع) بعد سعر الفرع */
  basePrice: number
  variants: Variant[]
  artKey: string | null
  imagePath: string | null
  /** المتاح للبيع؛ null = غير مقيَّد بمخزون */
  avl: number | null
  minLevel: number
}

type CatRow = { id: string; name: string; icon: string | null }
type ProdRow = {
  id: string
  category_id: string | null
  name: string
  base_price: number
  art_key: string | null
  image_path: string | null
  track_stock: boolean
  min_level: number
}
type VarRow = { id: string; product_id: string; name: string; price: number }
type BpRow = { product_id: string; variant_id: string | null; price: number }
type RecRow = { product_id: string; ingredient_id: string; qty_per_unit: number }
type StockRow = { kind: 'ingredient' | 'product'; ingredient_id: string | null; product_id: string | null; qty: number }

// يجلب كتالوج الأصناف + أسعار الفرع + المتاح من المخزون. أعمدة محددة فقط (بدون select('*')).
export function useCatalog(orgId: string | undefined, branchId: string | null) {
  const [categories, setCategories] = useState<CatalogCategory[]>([])
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!orgId || !branchId) return
    let cancelled = false
    setLoading(true)
    Promise.all([
      supabase.from('categories').select('id, name, icon').eq('org_id', orgId).order('sort_order').order('name'),
      supabase
        .from('products')
        .select('id, category_id, name, base_price, art_key, image_path, track_stock, min_level')
        .eq('org_id', orgId)
        .eq('is_active', true)
        .order('sort_order')
        .order('name'),
      supabase.from('product_variants').select('id, product_id, name, price').eq('org_id', orgId).order('sort_order'),
      supabase.from('branch_prices').select('product_id, variant_id, price').eq('branch_id', branchId),
      supabase.from('recipes').select('product_id, ingredient_id, qty_per_unit').eq('org_id', orgId),
      supabase.from('v_branch_stock').select('kind, ingredient_id, product_id, qty').eq('branch_id', branchId),
    ]).then(async ([c, p, v, bp, rc, st]) => {
      if (cancelled) return
      const failed = [c, p, v, bp, rc, st].some((r) => r.error)
      if (failed) {
        const saved = await cacheGet<{ categories: CatRow[]; products: CatalogProduct[] }>('cachedCatalog', `${orgId}|${branchId}`)
        if (cancelled) return
        if (saved) {
          setCategories(saved.categories)
          setProducts(saved.products)
          setError(null)
          setLoading(false)
          return
        }
        setError('تعذّر تحميل الأصناف. تأكد من الاتصال ثم أعد المحاولة.')
        setLoading(false)
        return
      }

      const prices = new Map<string, number>()
      ;((bp.data ?? []) as BpRow[]).forEach((r) => prices.set(`${r.product_id}|${r.variant_id ?? ''}`, Number(r.price)))

      const varsBy = new Map<string, Variant[]>()
      ;((v.data ?? []) as VarRow[]).forEach((r) => {
        const list = varsBy.get(r.product_id) ?? []
        // نفس ترتيب checkout: سعر الفرع للنوع ← سعر النوع
        list.push({ id: r.id, name: r.name, price: prices.get(`${r.product_id}|${r.id}`) ?? Number(r.price) })
        varsBy.set(r.product_id, list)
      })

      const recBy = new Map<string, RecRow[]>()
      ;((rc.data ?? []) as RecRow[]).forEach((r) => {
        const list = recBy.get(r.product_id) ?? []
        list.push(r)
        recBy.set(r.product_id, list)
      })

      const ingStock = new Map<string, number>()
      const prodStock = new Map<string, number>()
      ;((st.data ?? []) as StockRow[]).forEach((r) => {
        if (r.kind === 'ingredient' && r.ingredient_id) ingStock.set(r.ingredient_id, Number(r.qty))
        if (r.kind === 'product' && r.product_id) prodStock.set(r.product_id, Number(r.qty))
      })

      const list: CatalogProduct[] = ((p.data ?? []) as ProdRow[]).map((r) => {
        const variants = varsBy.get(r.id) ?? []
        const basePrice = prices.get(`${r.id}|`) ?? Number(r.base_price)
        const recipe = recBy.get(r.id)
        let avl: number | null = null
        if (recipe && recipe.length) {
          avl = Math.max(
            0,
            Math.floor(Math.min(...recipe.map((x) => (ingStock.get(x.ingredient_id) ?? 0) / Number(x.qty_per_unit))) + 1e-9),
          )
        } else if (r.track_stock) {
          avl = Math.max(0, Math.floor(prodStock.get(r.id) ?? 0))
        }
        return {
          id: r.id,
          name: r.name,
          categoryId: r.category_id,
          price: variants.length ? Math.min(...variants.map((x) => x.price)) : basePrice,
          basePrice,
          variants,
          artKey: r.art_key,
          imagePath: r.image_path,
          avl,
          minLevel: Number(r.min_level),
        }
      })

      setCategories((c.data ?? []) as CatRow[])
      setProducts(list)
      void cachePut('cachedCatalog', `${orgId}|${branchId}`, { categories: c.data ?? [], products: list })
      setError(null)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [orgId, branchId, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { categories, products, loading, error, reload }
}
