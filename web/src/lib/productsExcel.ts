import { saveBlob } from './csv'

export const TEMPLATE_HEADERS = ['name', 'category', 'base_price', 'cost', 'art_key', 'min_level', 'track_stock'] as const
type Header = (typeof TEMPLATE_HEADERS)[number]

// أسماء بديلة مقبولة لرؤوس الأعمدة
const ALIASES: Record<string, Header> = {
  name: 'name', 'الصنف': 'name', 'الاسم': 'name', 'اسم الصنف': 'name',
  category: 'category', 'القسم': 'category',
  base_price: 'base_price', price: 'base_price', 'السعر': 'base_price', 'سعر البيع': 'base_price',
  cost: 'cost', 'التكلفة': 'cost',
  art_key: 'art_key', 'الرسم': 'art_key',
  min_level: 'min_level', 'حد التنبيه': 'min_level',
  track_stock: 'track_stock', 'متابعة المخزون': 'track_stock',
}

export type ParsedRow = {
  line: number
  name: string
  category: string | null // null = غير مذكور
  price: number | null
  cost: number | null
  art: string | null
  min: number | null
  track: boolean | null
  errors: string[]
  warnings: string[]
}

type Cell = { value: unknown }

// قيمة الخلية كنص (تدعم النص المنسق والصيغ والروابط)
function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; result?: unknown; text?: unknown }
    if (o.richText) return o.richText.map((r) => r.text).join('').trim()
    if (o.result !== undefined) return cellText(o.result)
    if (o.text !== undefined) return cellText(o.text)
    if (v instanceof Date) return v.toISOString()
    return ''
  }
  return String(v).trim()
}

const toNum = (s: string) => Number(s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/,/g, '').replace('٫', '.'))

function parseBool(s: string): boolean | undefined {
  const x = s.trim().toLowerCase()
  if (['1', 'true', 'yes', 'y', 'نعم', 'صح', 'ايوه', 'أيوه', '١'].includes(x)) return true
  if (['0', 'false', 'no', 'n', 'لا', 'خطأ', '٠'].includes(x)) return false
  return undefined
}

async function loadExcel() {
  const mod = (await import('exceljs')) as unknown as { default?: typeof import('exceljs') } & typeof import('exceljs')
  return mod.default ?? mod
}

export async function downloadTemplate(artKeys: string[]) {
  const ExcelJS = await loadExcel()
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('الأصناف', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] })
  const head = ws.addRow([...TEMPLATE_HEADERS])
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC2410C' } }
    c.alignment = { horizontal: 'center' }
  })
  ws.addRow(['برجر لحم', 'ساندوتشات', 45, 22, 'burger', 5, 'نعم'])
  ws.addRow(['بطاطس', 'جانبية', 20, 8, 'fries', 0, 'لا'])
  ws.columns.forEach((c) => { c.width = 18 })

  const help = wb.addWorksheet('تعليمات', { views: [{ rightToLeft: true }] })
  const lines = [
    'name: اسم الصنف (إلزامي). لو الاسم موجود يُحدَّث الصنف، وإلا يُضاف صنف جديد.',
    'category: اسم القسم. لو غير موجود يُنشأ قسم جديد. اتركه فارغًا لعدم التغيير.',
    'base_price: سعر البيع (إلزامي، أكبر من صفر).',
    'cost: تكلفة الوحدة (اختياري). اتركها فارغة لعدم التغيير.',
    'art_key: الرسم الافتراضي. القيم المتاحة: ' + artKeys.join(', '),
    'min_level: حد تنبيه المخزون (صفر أو أكثر).',
    'track_stock: متابعة المخزون: نعم/لا (أو 1/0).',
    'الخانة الفارغة في صنف موجود = لا تغيير. وفي صنف جديد = القيمة الافتراضية.',
  ]
  lines.forEach((l) => help.addRow([l]))
  help.getColumn(1).width = 100

  const buf = await wb.xlsx.writeBuffer()
  saveBlob('قالب-استيراد-الأصناف.xlsx', new Blob([buf as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
}

export async function parseProductsFile(
  file: File,
  artKeys: string[],
): Promise<{ rows: ParsedRow[]; fileError: string | null }> {
  const ExcelJS = await loadExcel()
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(await file.arrayBuffer())
  } catch {
    return { rows: [], fileError: 'تعذّرت قراءة الملف. استخدم ملف Excel بصيغة xlsx.' }
  }
  const ws = wb.worksheets[0]
  if (!ws) return { rows: [], fileError: 'الملف لا يحتوي على أوراق.' }

  // الصف الأول رؤوس الأعمدة
  const colOf = new Map<Header, number>()
  ws.getRow(1).eachCell((c: Cell, col: number) => {
    const key = ALIASES[cellText(c.value).toLowerCase()] ?? ALIASES[cellText(c.value)]
    if (key && !colOf.has(key)) colOf.set(key, col)
  })
  if (!colOf.has('name') || !colOf.has('base_price')) {
    return { rows: [], fileError: 'الصف الأول يجب أن يحتوي على عمودي name و base_price على الأقل. نزّل القالب.' }
  }
  const get = (r: ReturnType<typeof ws.getRow>, k: Header) => {
    const col = colOf.get(k)
    return col ? cellText(r.getCell(col).value) : ''
  }

  const rows: ParsedRow[] = []
  const seen = new Set<string>()
  const maxRow = Math.min(ws.rowCount, 2001)
  for (let i = 2; i <= maxRow; i++) {
    const r = ws.getRow(i)
    const name = get(r, 'name').replace(/\s+/g, ' ')
    const priceS = get(r, 'base_price')
    const costS = get(r, 'cost')
    const artS = get(r, 'art_key')
    const minS = get(r, 'min_level')
    const trackS = get(r, 'track_stock')
    const catS = get(r, 'category')
    if (!name && !priceS && !costS && !artS && !minS && !trackS && !catS) continue // صف فارغ

    const row: ParsedRow = {
      line: i, name, category: catS ? catS.replace(/\s+/g, ' ') : null,
      price: null, cost: null, art: null, min: null, track: null, errors: [], warnings: [],
    }
    if (!name) row.errors.push('الاسم فارغ')
    else if (name.length > 120) row.errors.push('الاسم أطول من 120 حرفًا')
    else if (seen.has(name)) row.errors.push('الاسم مكرر في الملف')
    seen.add(name)

    const price = toNum(priceS)
    if (priceS === '' || !Number.isFinite(price) || price <= 0) row.errors.push('سعر البيع يجب أن يكون أكبر من صفر')
    else row.price = price

    if (costS !== '') {
      const c = toNum(costS)
      if (!Number.isFinite(c) || c < 0) row.errors.push('التكلفة غير صالحة')
      else row.cost = c
    }
    if (minS !== '') {
      const m = toNum(minS)
      if (!Number.isFinite(m) || m < 0) row.errors.push('حد التنبيه غير صالح')
      else row.min = m
    }
    if (trackS !== '') {
      const b = parseBool(trackS)
      if (b === undefined) row.warnings.push(`قيمة track_stock «${trackS}» غير مفهومة وستُتجاهل`)
      else row.track = b
    }
    if (artS !== '') {
      if (artKeys.includes(artS)) row.art = artS
      else row.warnings.push(`art_key «${artS}» غير معروف وسيُتجاهل`)
    }
    rows.push(row)
  }
  if (ws.rowCount > 2001) return { rows, fileError: 'تمت قراءة أول 2000 صف فقط. قسّم الملف.' }
  return { rows, fileError: null }
}
