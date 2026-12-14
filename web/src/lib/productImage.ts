import { supabase } from './supabase'
import { AN, art } from './art'

// صورة الصنف: من Storage لو مرفوعة، وإلا الرسم الافتراضي (SVG) حسب art_key
export function productImage(p: { imagePath: string | null; artKey: string | null; name: string }): string {
  if (p.imagePath) return supabase.storage.from('product-images').getPublicUrl(p.imagePath).data.publicUrl
  return art(p.artKey ?? AN[p.name] ?? null)
}
