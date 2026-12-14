import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !key) {
  throw new Error('مفاتيح .env ناقصة: VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY')
}

// RLS في المتصفح، الطبقة الحقيقية من الحماية هي RLS.
// لا تضع أي sb_secret أو service_role.
export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
})
