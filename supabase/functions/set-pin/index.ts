import { audit, isUuid, json, PIN_RE, readBody, requireOwner, serve } from '../_shared/mod.ts'

// للمالك فقط: تغيير PIN بائع/مدير.
serve(async (req) => {
  const ctx = await requireOwner(req)
  if (ctx instanceof Response) return ctx
  const b = await readBody(req)
  const pin = typeof b.pin === 'string' ? b.pin : ''
  if (!isUuid(b.membershipId)) return json({ ok: false, error: 'invalid_membership' }, 400)
  if (!PIN_RE.test(pin)) return json({ ok: false, error: 'invalid_pin' }, 400)

  const { db, orgId, userId } = ctx
  const { data: m } = await db.from('memberships').select('id, org_id, role').eq('id', b.membershipId).maybeSingle()
  if (!m || m.org_id !== orgId || m.role === 'owner') return json({ ok: false, error: 'invalid_membership' }, 400)

  const { error } = await db.rpc('set_member_pin', { p_membership: m.id, p_pin: pin })
  if (error) {
    if (error.code === '23505') return json({ ok: false, error: 'pin_duplicate' }, 409)
    console.error('set_member_pin', error.message)
    return json({ ok: false, error: 'pin_failed' }, 500)
  }
  await audit(db, orgId, userId, 'SET_PIN', 'memberships', m.id, null)
  return json({ ok: true })
})
