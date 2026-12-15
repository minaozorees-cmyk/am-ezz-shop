import { createClient } from 'npm:@supabase/supabase-js@2'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// غلاف موحّد: CORS + POST فقط + التقاط الأخطاء غير المتوقعة
export function serve(fn: (req: Request) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
    if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
    try {
      return await fn(req)
    } catch (e) {
      console.error('unhandled', e)
      return json({ ok: false, error: 'server_error' }, 500)
    }
  })
}

const url = () => Deno.env.get('SUPABASE_URL')!
// لو المفاتيح القديمة معطّلة في المشروع: أضف SB_SECRET_KEY و SB_PUBLISHABLE_KEY كـ secrets
const secretKey = () => Deno.env.get('SB_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const publishableKey = () => Deno.env.get('SB_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

export function admin(): SupabaseClient {
  return createClient(url(), secretKey(), noSession)
}
export function publicClient(): SupabaseClient {
  return createClient(url(), publishableKey(), noSession)
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json()
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

export type OwnerCtx = { db: SupabaseClient; userId: string; orgId: string }

// يتحقق أن المتصل مالك فعّال. يرجع السياق أو Response جاهز للإرجاع.
export async function requireOwner(req: Request): Promise<OwnerCtx | Response> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ ok: false, error: 'unauthorized' }, 401)
  const db = admin()
  const { data: u, error: uErr } = await db.auth.getUser(token)
  if (uErr || !u.user) return json({ ok: false, error: 'unauthorized' }, 401)
  const { data: m, error: mErr } = await db
    .from('memberships')
    .select('org_id')
    .eq('user_id', u.user.id)
    .eq('role', 'owner')
    .eq('is_active', true)
    .limit(1)
  if (mErr) {
    console.error('requireOwner memberships', mErr.message)
    return json({ ok: false, error: 'server_error', detail: mErr.message }, 500)
  }
  if (!m || m.length === 0) return json({ ok: false, error: 'forbidden' }, 403)
  return { db, userId: u.user.id, orgId: m[0].org_id as string }
}

export async function audit(
  db: SupabaseClient, orgId: string, actor: string | null, action: string,
  table: string, recordId: string, after: unknown,
) {
  const { error } = await db.from('audit_log').insert({
    org_id: orgId, actor_id: actor, action, table_name: table, record_id: recordId, after,
  })
  if (error) console.error('audit failed', error.message)
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

export function randomHex(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes))
  return Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const PIN_RE = /^[0-9]{4,8}$/
