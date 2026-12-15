// تصدير CSV متوافق مع Excel العربي: UTF-8 مع BOM وأسطر CRLF.
export type CsvCell = string | number | null | undefined
export type CellFmt = 'text' | 'money' | 'int' | 'pct' | 'qty'
// totals/fmts تستخدمها صيغة xlsx فقط (CSV يتجاهلها ويبقى كما هو)
export type CsvSection = { title?: string; headers: string[]; rows: CsvCell[][]; totals?: CsvCell[]; fmts?: CellFmt[] }

// خلية نصية تبدأ بهذه الرموز قد تُفسَّر كمعادلة في Excel (حقن صيغ)، فنسبقها بفاصلة علوية
const FORMULA = /^[=+\-@\t\r]/

function cell(v: CsvCell): string {
  if (v === null || v === undefined) return ''
  let s: string
  if (typeof v === 'number') {
    s = Number.isFinite(v) ? String(Math.round(v * 100) / 100) : ''
  } else {
    s = FORMULA.test(v) ? "'" + v : v
  }
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

const line = (r: CsvCell[]) => r.map(cell).join(',')

export function buildCsv(meta: [string, string][], sections: CsvSection[]): string {
  const out: string[] = meta.map(([k, v]) => line([k, v]))
  for (const sec of sections) {
    out.push('')
    if (sec.title) out.push(line([sec.title]))
    out.push(line(sec.headers))
    for (const r of sec.rows) out.push(line(r))
  }
  return '﻿' + out.join('\r\n') + '\r\n'
}

export function downloadCsv(filename: string, meta: [string, string][], sections: CsvSection[]) {
  saveBlob(filename, new Blob([buildCsv(meta, sections)], { type: 'text/csv;charset=utf-8' }))
}

export function saveBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
