import { supabase } from './supabase'
import { BUILD } from './build'
import { saveBlob } from './csv'

// ترتيب الأب أولاً (نفس ترتيب الاستيراد في SQL)
export const BACKUP_TABLES = [
  'organizations', 'memberships', 'branches', 'categories', 'ingredients', 'products',
  'product_variants', 'recipes', 'branch_prices', 'product_costs', 'branch_stock',
  'shifts', 'sales', 'sale_items', 'purchases', 'expenses', 'stock_movements',
] as const

export const TABLE_LABELS: Record<string, string> = {
  organizations: 'المؤسسة والإعدادات', memberships: 'الأعضاء (بدون PIN)', branches: 'الفروع',
  categories: 'الأقسام', ingredients: 'المكونات', products: 'الأصناف', product_variants: 'أنواع الأصناف',
  recipes: 'الوصفات', branch_prices: 'أسعار الفروع', product_costs: 'تكلفة الأصناف',
  branch_stock: 'أرصدة المخزون', shifts: 'الورديات', sales: 'الفواتير', sale_items: 'بنود الفواتير',
  purchases: 'المشتريات', expenses: 'المصروفات', stock_movements: 'حركات المخزون',
}

export type BackupFile = {
  format: 'am-ezz-backup'
  version: 1
  build?: string
  exported_at?: string
  org_id: string
  tables: Record<string, unknown[]>
}

export type ImportMode = 'add' | 'replace'
export type ImportResult = { mode: ImportMode; inserted: Record<string, number>; skipped: Record<string, number> }

const PAGE = 1000

// آخر نسخة احتياطية تمت من هذا الجهاز (للتذكير فقط، لا تُرسل لأي خادم)
const LAST_KEY = 'am-ezz:last-backup'
export const BACKUP_STALE_DAYS = 7

export function getLastBackup(): Date | null {
  try {
    const v = localStorage.getItem(LAST_KEY)
    const d = v ? new Date(v) : null
    return d && !Number.isNaN(d.getTime()) ? d : null
  } catch {
    return null
  }
}

function markBackup(d: Date) {
  try {
    localStorage.setItem(LAST_KEY, d.toISOString())
  } catch {
    // التخزين غير متاح: نتجاهل، التذكير فقط
  }
}

function rpcMessage(err: { code?: string; message: string }): string {
  if (err.message.includes('backup belongs to another organization')) return 'هذه النسخة تخص مؤسسة أخرى ولا يمكن استيرادها هنا.'
  if (err.message.includes('invalid backup format')) return 'الملف ليس نسخة احتياطية صالحة من عم عز.'
  if (err.code === '42501') return 'هذه العملية للمالك فقط.'
  if (err.code === '28000') return 'انتهت الجلسة، سجّل الدخول من جديد.'
  if (err.code === '57014') return 'استغرقت العملية وقتًا أطول من المسموح. لم يتغير شيء.'
  return `تعذّر التنفيذ: ${err.message}`
}

async function exportTable(table: string): Promise<unknown[]> {
  const out: unknown[] = []
  for (let off = 0; ; off += PAGE) {
    const { data, error } = await supabase.rpc('backup_export', { p_table: table, p_offset: off, p_limit: PAGE })
    if (error) throw new Error(`${TABLE_LABELS[table] ?? table}: ${rpcMessage(error)}`)
    const rows = (data ?? []) as unknown[]
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

const slug = (s: string) => s.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '')

/** يقرأ كل الجداول ويحفظ ملف JSON واحدًا. يرجع عدد الصفوف لكل جدول. */
export async function exportBackup(
  orgId: string,
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<{ filename: string; counts: Record<string, number> }> {
  const tables: Record<string, unknown[]> = {}
  const counts: Record<string, number> = {}
  for (let i = 0; i < BACKUP_TABLES.length; i++) {
    const t = BACKUP_TABLES[i]
    onProgress?.(i, BACKUP_TABLES.length, TABLE_LABELS[t])
    tables[t] = await exportTable(t)
    counts[t] = tables[t].length
  }
  onProgress?.(BACKUP_TABLES.length, BACKUP_TABLES.length, '')

  const orgRow = (tables.organizations[0] ?? {}) as { name?: unknown }
  const orgName = typeof orgRow.name === 'string' && slug(orgRow.name) ? slug(orgRow.name) : orgId.slice(0, 8)
  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const filename = `backup-am-ezz-${orgName}-${day}.json`

  // JSON مضغوط، لكن كل جدول في سطر مستقل ليسهل الفحص
  const head = {
    format: 'am-ezz-backup', version: 1, build: BUILD, exported_at: now.toISOString(), org_id: orgId, counts,
  }
  const parts: string[] = [JSON.stringify(head).slice(0, -1), ',"tables":{\n']
  BACKUP_TABLES.forEach((t, i) => {
    parts.push(`${JSON.stringify(t)}:${JSON.stringify(tables[t])}${i < BACKUP_TABLES.length - 1 ? ',\n' : '\n'}`)
  })
  parts.push('}}\n')
  saveBlob(filename, new Blob(parts, { type: 'application/json' }))
  markBackup(now)
  return { filename, counts }
}

export type ParsedBackup =
  | { ok: true; file: BackupFile; counts: Record<string, number> }
  | { ok: false; message: string }

export function parseBackup(text: string, orgId: string): ParsedBackup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, message: 'الملف ليس JSON صالحًا.' }
  }
  const f = raw as Partial<BackupFile> | null
  if (!f || f.format !== 'am-ezz-backup' || f.version !== 1 || !f.tables || typeof f.tables !== 'object') {
    return { ok: false, message: 'الملف ليس نسخة احتياطية صالحة من عم عز.' }
  }
  if (f.org_id !== orgId) return { ok: false, message: 'هذه النسخة تخص مؤسسة أخرى ولا يمكن استيرادها هنا.' }
  const counts: Record<string, number> = {}
  for (const t of BACKUP_TABLES) {
    const rows = (f.tables as Record<string, unknown>)[t]
    if (rows !== undefined && !Array.isArray(rows)) return { ok: false, message: `جدول غير صالح في الملف: ${t}` }
    counts[t] = Array.isArray(rows) ? rows.length : 0
  }
  return { ok: true, file: f as BackupFile, counts }
}

export async function importBackup(
  file: BackupFile,
  mode: ImportMode,
): Promise<{ ok: true; result: ImportResult } | { ok: false; message: string }> {
  const { data, error } = await supabase.rpc('backup_import', { p_data: file, p_mode: mode })
  if (error) return { ok: false, message: rpcMessage(error) }
  return { ok: true, result: data as ImportResult }
}
