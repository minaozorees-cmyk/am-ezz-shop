import { admin, audit, isUuid, json, PIN_RE, randomHex, readBody, requireOwner, serve } from '../_shared/mod.ts'

// للمالك فقط: ينشئ مستخدم Auth + profiles + memberships + PIN. أي فشل = تراجع كامل.
serve(async (req) => {
  const ctx = await requireOwner(req)
  if (ctx instanceof Response) return ctx
  const b = await readBody(req)

  const displayName = typeof b.displayName === 'string' ? b.displayName.trim() : ''
  const role = b.role
  const pin = typeof b.pin === 'string' ? b.pin : ''
  if (displayName.length < 2 || displayName.length > 60) return json({ ok: false, error: 'invalid_name' }, 400)
  if (role !== 'seller' && role !== 'manager') return json({ ok: false, error: 'invalid_role' }, 400)
  if (!PIN_RE.test(pin)) return json({ ok: false, error: 'invalid_pin' }, 400)
  if (!isUuid(b.branchId)) return json({ ok: false, error: 'invalid_branch' }, 400)

  const { db, orgId, userId: ownerId } = ctx
  const { data: br } = await db.from('branches').select('id, org_id, is_active').eq('id', b.branchId).maybeSingle()
  if (!br || br.org_id !== orgId || !br.is_active) return json({ ok: false, error: 'invalid_branch' }, 400)

  // 1) مستخدم Auth بإيميل داخلي لا يُستخدم وكلمة مرور عشوائية لا يعرفها أحد
  const email = `seller-${crypto.randomUUID()}@sellers.invalid`
  const { data: created, error: cErr } = await db.auth.admin.createUser({
    email,
    password: randomHex(24),
    email_confirm: true,
    user_metadata: { display_name: displayName },
  })
  if (cErr || !created.user) {
    console.error('createUser', cErr?.message)
    return json({ ok: false, error: 'create_user_failed', detail: cErr?.message ?? 'no user returned' }, 500)
  }
  const uid = created.user.id
  const rollback = async () => { await db.auth.admin.deleteUser(uid) } // CASCADE يحذف profiles/memberships

  // 2) profiles (لا يوجد trigger يُنشئه)
  const { error: pErr } = await db.from('profiles').upsert({ id: uid, org_id: orgId, full_name: displayName })
  if (pErr) {
    console.error('profiles', pErr.message)
    await rollback()
    return json({ ok: false, error: 'profile_failed', detail: pErr.message }, 500)
  }

  // 3) memberships
  const { data: mem, error: mErr } = await db
    .from('memberships')
    .insert({ user_id: uid, org_id: orgId, branch_id: br.id, role, display_name: displayName, is_active: true })
    .select('id')
    .single()
  if (mErr || !mem) {
    console.error('memberships', mErr?.message)
    await rollback()
    return json({ ok: false, error: 'membership_failed', detail: mErr?.message ?? 'no membership returned' }, 500)
  }

  // 4) PIN (يرفض المكرر داخل الفرع)
  const { error: sErr } = await db.rpc('set_member_pin', { p_membership: mem.id, p_pin: pin })
  if (sErr) {
    await rollback()
    if (sErr.code === '23505') return json({ ok: false, error: 'pin_duplicate' }, 409)
    console.error('set_member_pin', sErr.message)
    return json({ ok: false, error: 'pin_failed', detail: sErr.message }, 500)
  }

  await audit(db, orgId, ownerId, 'CREATE_SELLER', 'memberships', mem.id, { role, branch_id: br.id, display_name: displayName })
  return json({ ok: true, membershipId: mem.id })
})
