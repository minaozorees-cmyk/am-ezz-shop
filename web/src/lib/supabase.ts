import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !key) {
  throw new Error('ملف .env ناقص: VITE_SUPABASE_URL و VITE_SUPABASE_PUBLISHABLE_KEY')
}

// المفتاح Publishable آمن في المتصفح؛ الحماية الحقيقية من RLS.
// لا تضع هنا أبداً sb_secret_ أو service_role.
export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
})
