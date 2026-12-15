import { supabase } from './supabase'
import type { Shift, ShiftReport } from './types'

export type ApiResult<T = object> = ({ ok: true } & T) | { ok: false; message: string }

// يميّز نص الرسالة أولاً (أخطاء تتشارك نفس كود SQLSTATE)، ثم يرجع لرسالة عامة بالكود
function shiftError(err: { code?: string; message: string }): string {
  if (err.message === 'shift already open') return 'لديك وردية مفتوحة بالفعل. أغلقها أولًا.'
  if (err.message === 'shift already closed') return 'هذه الوردية مُغلقة بالفعل.'
  if (err.message === 'shift not found') return 'الوردية غير موجودة.'
  if (err.message === 'branch not found or inactive') return 'الفرع غير موجود أو متوقف.'
  if (err.message === 'invalid opening_cash') return 'أدخل رصيد بداية صالحًا (صفر أو أكثر).'
  if (err.message === 'invalid counted_cash') return 'أدخل المبلغ المعدود صالحًا (صفر أو أكثر).'
  if (err.code === '42501') return 'ليس لديك صلاحية لهذا الإجراء.'
  if (err.code === '28000') return 'انتهت الجلسة، سجّل الدخول من جديد.'
  return 'تعذّر تنفيذ الإجراء. تأكد من الاتصال وأعد المحاولة.'
}

export async function openShift(branchId: string, openingCash: number, note: string): Promise<ApiResult<{ shift: Shift }>> {
  const { data, error } = await supabase.rpc('open_shift', {
    p_branch: branchId,
    p_opening_cash: openingCash,
    p_note: note.trim() || null,
  })
  if (error) return { ok: false, message: shiftError(error) }
  return { ok: true, shift: data as Shift }
}

export async function closeShift(shiftId: string, countedCash: number, note: string): Promise<ApiResult> {
  const { error } = await supabase.rpc('close_shift', {
    p_shift: shiftId,
    p_counted_cash: countedCash,
    p_note: note.trim() || null,
  })
  if (error) return { ok: false, message: shiftError(error) }
  return { ok: true }
}

export async function shiftReport(shiftId: string): Promise<ApiResult<{ report: ShiftReport }>> {
  const { data, error } = await supabase.rpc('shift_report', { p_shift: shiftId })
  if (error) return { ok: false, message: shiftError(error) }
  return { ok: true, report: data as ShiftReport }
}

export async function listShifts(branchIds: string[], from: number, to: number): Promise<ApiResult<{ shifts: Shift[] }>> {
  const { data, error } = await supabase.rpc('list_shifts', {
    p_branches: branchIds,
    p_from: new Date(from).toISOString(),
    p_to: new Date(to).toISOString(),
  })
  if (error) return { ok: false, message: shiftError(error) }
  return { ok: true, shifts: (data ?? []) as Shift[] }
}
