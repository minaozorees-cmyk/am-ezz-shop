import { supabase } from './supabase'
import { callFn, fnMessage } from './fn'

export type ApiResult = { ok: true } | { ok: false; message: string }

const fail = (m: string): ApiResult => ({ ok: false, message: m })

export async function setPin(membershipId: string, pin: string): Promise<ApiResult> {
  const r = await callFn('set-pin', { membershipId, pin })
  return r.ok ? { ok: true } : fail(fnMessage(r.error))
}

export async function startDeviceLink(
  branchId: string,
): Promise<{ ok: true; code: string; expiresAt: string } | { ok: false; message: string }> {
  const r = await callFn<{ code: string; expiresAt: string }>('start-device-link', { branchId })
  return r.ok ? { ok: true, code: r.code, expiresAt: r.expiresAt } : fail(fnMessage(r.error))
}

export async function setMemberActive(membershipId: string, active: boolean): Promise<ApiResult> {
  const { error } = await supabase.rpc('set_member_active', { p_membership: membershipId, p_active: active })
  return error ? fail('تعذّر تنفيذ الإجراء. تأكد من الاتصال وأعد المحاولة.') : { ok: true }
}

export async function setDeviceRevoked(deviceId: string, revoked: boolean): Promise<ApiResult> {
  const { error } = await supabase.rpc('set_device_revoked', { p_device: deviceId, p_revoked: revoked })
  return error ? fail('تعذّر تنفيذ الإجراء. تأكد من الاتصال وأعد المحاولة.') : { ok: true }
}

export async function setMaxDiscount(orgId: string, pct: number): Promise<ApiResult> {
  const { error } = await supabase.rpc('set_max_discount_pct', { p_org: orgId, p_pct: pct })
  return error ? fail('تعذّر حفظ الحد الأقصى للخصم.') : { ok: true }
}
