export type NewSeller = {
  displayName: string
  branchId: string
  role: 'seller' | 'manager'
  pin: string
}

export type CreateSellerResult = { ok: true } | { ok: false; message: string }

// مؤقت: إنشاء البائع يحتاج Edge Function (حساب Auth + عضوية + PIN) وسيُبنى في الخطوة القادمة.
// وقتها يُستبدل الجسم بـ: supabase.functions.invoke('create-seller', { body: input })
export async function createSeller(_input: NewSeller): Promise<CreateSellerResult> {
  return {
    ok: false,
    message: 'إضافة البائع تحتاج Edge Function وستُفعَّل في الخطوة القادمة. لم يتم إنشاء أي حساب.',
  }
}
