import type { CellFmt, CsvCell, CsvSection } from './csv'
import { saveBlob } from './csv'

const NUM_FMT: Record<CellFmt, string> = {
  text: '@',
  money: '#,##0.00',
  int: '#,##0',
  pct: '0.0"%"',
  qty: '#,##0.###',
}

// اسم الورقة: حتى 31 حرفًا ولا يحتوي  [ ] : * ? / \  ولا يتكرر
function sheetName(raw: string, used: Set<string>) {
  const base = (raw.replace(/[[\]:*?/\\]/g, ' ').trim() || 'ورقة').slice(0, 31)
  let n = base, i = 2
  while (used.has(n.toLowerCase())) n = base.slice(0, 31 - String(i).length - 1) + ' ' + i++
  used.add(n.toLowerCase())
  return n
}

const val = (v: CsvCell) => (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? null : v)

/**
 * ملف Excel أصلي: ورقة لكل قسم من أقسام التقرير، اتجاه RTL، رأس عريض ملوّن مثبّت مع فلتر،
 * صف إجمالي، وتنسيق أرقام حقيقي (الخلايا أرقام فعلية يمكن جمعها وترتيبها).
 * المكتبة تُحمَّل عند أول استخدام فقط.
 */
export async function downloadXlsx(filename: string, meta: [string, string][], sections: CsvSection[]) {
  const mod = (await import('exceljs')) as unknown as { default?: typeof import('exceljs') } & typeof import('exceljs')
  const ExcelJS = mod.default ?? mod
  const wb = new ExcelJS.Workbook()
  wb.creator = 'عم عز'
  wb.created = new Date()
  const used = new Set<string>()

  for (const sec of sections) {
    const ws = wb.addWorksheet(sheetName(sec.title ?? meta[0]?.[1] ?? 'التقرير', used), {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: meta.length + 2 }],
    })
    // رأس الورقة: اسم التقرير والفترة والفرع
    meta.forEach(([k, v]) => {
      const r = ws.addRow([k, v])
      r.getCell(1).font = { bold: true }
    })
    ws.addRow([])
    const head = ws.addRow(sec.headers)
    head.eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC2410C' } }
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    })
    const headIdx = head.number
    const fmts = sec.fmts ?? []
    const widths = sec.headers.map((h) => h.length)

    const put = (cells: CsvCell[], bold = false) => {
      const row = ws.addRow(cells.map(val))
      cells.forEach((v, i) => {
        const c = row.getCell(i + 1)
        if (typeof v === 'number') {
          c.numFmt = NUM_FMT[fmts[i] && fmts[i] !== 'text' ? fmts[i] : 'qty']
          c.alignment = { horizontal: 'right' }
        }
        if (bold) {
          c.font = { bold: true }
          c.border = { top: { style: 'medium' } }
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1E0' } }
        }
        widths[i] = Math.max(widths[i] ?? 0, typeof v === 'number' ? 14 : String(v ?? '').length)
      })
    }
    sec.rows.forEach((r) => put(r))
    const lastData = ws.rowCount
    if (sec.totals && sec.rows.length) put(sec.totals, true)

    if (sec.rows.length) ws.autoFilter = { from: { row: headIdx, column: 1 }, to: { row: lastData, column: sec.headers.length } }
    ws.columns.forEach((col, i) => { col.width = Math.min(48, Math.max(12, (widths[i] ?? 10) + 3)) })
  }

  const buf = await wb.xlsx.writeBuffer()
  saveBlob(filename, new Blob([buf as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
}
