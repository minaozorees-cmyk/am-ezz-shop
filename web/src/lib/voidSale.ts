import { supabase } from './supabase'

// يطلب التأكيد والسبب ثم يلغي. يرجع null لو المستخدم تراجع، وإلا رسالة النتيجة
export async function voidSale(id: string, seq: number): Promise<string | null> {
  const reason = window.prompt(`إلغاء الفاتورة #${seq}؟ اكتب السبب (اختياري) ثم اضغط موافق.`, '')
  if (reason === null) return null
  const { error } = await supabase.rpc('void_sale', { p_sale: id, p_reason: reason.trim() || null })
  if (!error) return 'تم إلغاء الفاتورة'
  if (error.code === '42501') return 'ليس لديك صلاحية إلغاء هذه الفاتورة'
  if (error.code === '22023') return 'الفاتورة غير موجودة'
  return 'تعذّر الإلغاء. حدّث القائمة وتأكد من حالة الفاتورة.'
}
