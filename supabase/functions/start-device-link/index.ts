import { audit, isUuid, json, readBody, requireOwner, serve } from '../_shared/mod.ts'

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // بدون 0/O/1/I/L
function makeCode(len = 8): string {
  let out = ''
  const limit = 256 - (256 % ALPHABET.length)
  while (out.length < len) {
    for (const x of crypto.getRandomValues(new Uint8Array(len * 2))) {
      if (x < limit && out.length < len) out += ALPHABET[x % ALPHABET.length]
    }
  }
  return out
}

// للمالك فقط: يولّد كود ربط صالح 10 دقائق. الكود الصريح يُرجَع هنا فقط، والمخزَّن hash.
serve(async (req) => {
  const ctx = await requireOwner(req)
  if (ctx instanceof Response) return ctx
  const b = await readBody(req)
  if (!isUuid(b.branchId)) return json({ ok: false, error: 'invalid_branch' }, 400)

  const { db, orgId, userId } = ctx
  const { data: br } = await db.from('branches').select('id, org_id, is_active').eq('id', b.branchId).maybeSingle()
  if (!br || br.org_id !== orgId || !br.is_active) return json({ ok: false, error: 'invalid_branch' }, 400)

  const code = makeCode()
  const { data: exp, error } = await db.rpc('link_code_create', {
    p_org: orgId, p_branch: br.id, p_by: userId, p_code: code, p_minutes: 10,
  })
  if (error) {
    console.error('link_code_create', error.message)
    return json({ ok: false, error: 'server_error' }, 500)
  }
  await audit(db, orgId, userId, 'DEVICE_LINK_CODE', 'branches', br.id, null)
  return json({ ok: true, code, expiresAt: exp })
})
