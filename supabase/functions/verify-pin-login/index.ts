import { admin, isUuid, json, PIN_RE, publicClient, readBody, safeEqual, serve, sha256Hex } from '../_shared/mod.ts'

function sessionIdOf(accessToken: string): string | null {
  try {
    const p = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(p.padEnd(p.length + ((4 - (p.length % 4)) % 4), '=')))
    return isUuid(claims.session_id) ? claims.session_id : null
  } catch {
    return null
  }
}

// دخول البائع بالـ PIN من جهاز مربوط. يرجع status ∈ ok|invalid|locked|device_revoked
serve(async (req) => {
  const b = await readBody(req)
  const pin = typeof b.pin === 'string' ? b.pin : ''
  const secret = typeof b.deviceSecret === 'string' ? b.deviceSecret : ''
  if (!isUuid(b.deviceId) || !secret) return json({ ok: false, status: 'device_revoked' }, 400)
  if (!PIN_RE.test(pin)) return json({ ok: false, status: 'invalid' })

  const db = admin()

  // 1) سر الجهاز
  const { data: sec } = await db.from('device_secrets').select('secret_hash').eq('device_id', b.deviceId).maybeSingle()
  if (!sec || !safeEqual(sec.secret_hash as string, await sha256Hex(secret))) {
    return json({ ok: false, status: 'device_revoked' })
  }

  // 2) PIN (يعدّ المحاولات ويقفل 5 دقائق بعد 5 أخطاء)
  const { data: v, error: vErr } = await db.rpc('verify_member_pin', { p_device: b.deviceId, p_pin: pin })
  if (vErr) {
    console.error('verify_member_pin', vErr.message)
    return json({ ok: false, error: 'server_error' }, 500)
  }
  const row = Array.isArray(v) ? v[0] : v
  if (!row || row.status !== 'ok') return json({ ok: false, status: row?.status ?? 'invalid' })

  // 3) العضوية: لا مالك أبداً
  const { data: mem } = await db
    .from('memberships')
    .select('id, user_id, org_id, branch_id, role, display_name, is_active')
    .eq('id', row.membership_id)
    .maybeSingle()
  if (!mem || !mem.is_active || mem.role === 'owner' || !mem.branch_id) return json({ ok: false, status: 'invalid' })

  // 4) جلسة Supabase حقيقية بدون إرسال بريد: generateLink ثم verifyOtp
  const { data: u, error: uErr } = await db.auth.admin.getUserById(mem.user_id)
  if (uErr || !u.user?.email) return json({ ok: false, error: 'server_error' }, 500)
  const { data: link, error: lErr } = await db.auth.admin.generateLink({ type: 'magiclink', email: u.user.email })
  const tokenHash = link?.properties?.hashed_token
  if (lErr || !tokenHash) {
    console.error('generateLink', lErr?.message)
    return json({ ok: false, error: 'server_error' }, 500)
  }
  const { data: ses, error: sErr } = await publicClient().auth.verifyOtp({ token_hash: tokenHash, type: 'email' })
  const s = ses?.session
  if (sErr || !s) {
    console.error('verifyOtp', sErr?.message)
    return json({ ok: false, error: 'server_error' }, 500)
  }
  const sid = sessionIdOf(s.access_token)
  if (!sid) return json({ ok: false, error: 'server_error' }, 500)

  // 5) ربط الجلسة بالجهاز: جلسة واحدة فعّالة لكل جهاز
  await db.from('device_sessions').update({ ended_at: new Date().toISOString() }).eq('device_id', b.deviceId).is('ended_at', null)
  const { error: dErr } = await db.from('device_sessions').insert({
    session_id: sid, org_id: mem.org_id, branch_id: mem.branch_id, device_id: b.deviceId,
    user_id: mem.user_id, membership_id: mem.id,
  })
  if (dErr) {
    console.error('device_sessions', dErr.message)
    return json({ ok: false, error: 'server_error' }, 500)
  }

  return json({
    ok: true,
    status: 'ok',
    accessToken: s.access_token,
    refreshToken: s.refresh_token,
    member: { id: mem.id, role: mem.role, branchId: mem.branch_id, displayName: mem.display_name },
  })
})
