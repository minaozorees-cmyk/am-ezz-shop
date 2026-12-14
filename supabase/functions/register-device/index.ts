import { admin, json, randomHex, readBody, serve, sha256Hex } from '../_shared/mod.ts'

// الجهاز الجديد (بدون تسجيل دخول): كود الربط + اسم اختياري → device_id + device_secret.
// device_secret يُعرض مرة واحدة ويُحفظ على الجهاز؛ في القاعدة hash فقط.
serve(async (req) => {
  const b = await readBody(req)
  const code = typeof b.code === 'string' ? b.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 40) : ''
  if (code.length !== 8) return json({ ok: false, error: 'invalid_code' }, 400)

  const secret = randomHex(32)
  const { data, error } = await admin().rpc('link_code_consume', {
    p_code: code, p_name: name, p_secret_hash: await sha256Hex(secret),
  })
  if (error) {
    console.error('link_code_consume', error.message)
    return json({ ok: false, error: 'server_error' }, 500)
  }
  const row = Array.isArray(data) ? data[0] : data
  if (!row || row.o_status !== 'ok') return json({ ok: false, error: 'invalid_code' }, 400)
  return json({ ok: true, deviceId: row.o_device_id, deviceSecret: secret, branchId: row.o_branch_id })
})
