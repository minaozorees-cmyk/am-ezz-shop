import { useMemo } from 'react'
import { f } from '../../lib/format'
import { downloadCsv } from '../../lib/csv'
import { num, useReport, type InventoryReport, type StockItem, type StockMove } from '../../lib/reportApi'
import { DataTable, ExportBar, Kpi, Section, State, csvMeta, fileName, fmtInt, fmtQty, sum, useSort, type Col, type RCtx } from './shared'

const REASON: Record<string, string> = { sale: 'بيع', purchase: 'توريد', adjust: 'تعديل رصيد', adjustment: 'تعديل رصيد', void: 'إلغاء فاتورة' }
const KIND: Record<string, string> = { ingredient: 'خامة', product: 'منتج' }
const withUnit = (qty: number, unit: string | null) => fmtQty(qty) + (unit ? ' ' + unit : '')

export default function InventoryTab({ ctx }: { ctx: RCtx }) {
  const { data, loading, error, reload } = useReport<InventoryReport>('report_inventory', {
    p_branches: ctx.branchIds, p_from: ctx.from, p_to: ctx.to,
  })

  const items = useMemo<StockItem[]>(
    () => (data?.items ?? []).map((r) => ({ ...r, qty: num(r.qty), avg_cost: num(r.avg_cost), value: num(r.value), min_level: num(r.min_level) })),
    [data],
  )
  const moves = useMemo<StockMove[]>(
    () => (data?.movements ?? []).map((r) => ({ ...r, in_qty: num(r.in_qty), out_qty: num(r.out_qty), moves: num(r.moves) })),
    [data],
  )
  const reasons = (data?.by_reason ?? []).map((r) => ({ ...r, in_qty: num(r.in_qty), out_qty: num(r.out_qty), moves: num(r.moves) }))

  const low = useMemo(() => items.filter((i) => i.low), [items])
  const perBranch = useMemo(() => {
    const m = new Map<string, { branch: string; value: number; count: number; low: number }>()
    for (const i of items) {
      const x = m.get(i.branch_id) ?? { branch: i.branch, value: 0, count: 0, low: 0 }
      x.value += i.value
      x.count += 1
      if (i.low) x.low += 1
      m.set(i.branch_id, x)
    }
    return [...m.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.value - a.value)
  }, [items])

  type PB = (typeof perBranch)[number]
  const bCols: Col<PB>[] = [
    { key: 'branch', label: 'الفرع', val: (r) => r.branch, total: () => 'الإجمالي' },
    { key: 'count', label: 'عدد الأصناف', kind: 'int', val: (r) => r.count, total: (rs) => sum(rs, (r) => r.count) },
    { key: 'value', label: 'قيمة المخزون', kind: 'money', val: (r) => r.value, total: (rs) => sum(rs, (r) => r.value) },
    { key: 'low', label: 'تحت الحد الأدنى', kind: 'int', val: (r) => r.low, total: (rs) => sum(rs, (r) => r.low) },
  ]
  const stockCols: Col<StockItem>[] = [
    { key: 'branch', label: 'الفرع', val: (r) => r.branch },
    { key: 'name', label: 'الصنف', val: (r) => r.name },
    { key: 'kind', label: 'النوع', val: (r) => KIND[r.kind] ?? r.kind },
    { key: 'qty', label: 'الكمية', kind: 'qty', val: (r) => r.qty, show: (r) => withUnit(r.qty, r.unit) },
    { key: 'min', label: 'الحد الأدنى', kind: 'qty', val: (r) => r.min_level },
    { key: 'cost', label: 'متوسط التكلفة', kind: 'money', val: (r) => r.avg_cost },
    { key: 'value', label: 'القيمة', kind: 'money', val: (r) => r.value, total: (rs) => sum(rs, (r) => r.value) },
  ]
  const moveCols: Col<StockMove>[] = [
    { key: 'name', label: 'الصنف', val: (r) => r.name },
    { key: 'kind', label: 'النوع', val: (r) => KIND[r.kind] ?? r.kind },
    { key: 'in', label: 'وارد', kind: 'qty', val: (r) => r.in_qty, show: (r) => withUnit(r.in_qty, r.unit), total: (rs) => sum(rs, (r) => r.in_qty) },
    { key: 'out', label: 'صادر', kind: 'qty', val: (r) => r.out_qty, show: (r) => withUnit(r.out_qty, r.unit), total: (rs) => sum(rs, (r) => r.out_qty) },
    { key: 'moves', label: 'عدد الحركات', kind: 'int', val: (r) => r.moves, total: (rs) => sum(rs, (r) => r.moves) },
  ]

  const bs = useSort(perBranch, bCols, { key: 'value', dir: -1 })
  const lows = useSort(low, stockCols, { key: 'qty', dir: 1 })
  const all = useSort(items, stockCols, { key: 'value', dir: -1 })
  const mv = useSort(moves, moveCols, { key: 'moves', dir: -1 })

  const exportCsv = () =>
    downloadCsv(fileName(ctx, 'inventory'), [...csvMeta(ctx, 'تقرير المخزون'), ['ملاحظة', 'المخزون لقطة حالية؛ الحركة للفترة المحددة']], [
      { title: 'قيمة المخزون لكل فرع', headers: bCols.map((c) => c.label), rows: bs.sorted.map((r) => bCols.map((c) => c.val(r))) },
      { title: 'تنبيهات المخزون', headers: [...stockCols.map((c) => c.label), 'الوحدة'], rows: lows.sorted.map((r) => [...stockCols.map((c) => c.val(r)), r.unit ?? '']) },
      { title: 'كل الأصناف', headers: [...stockCols.map((c) => c.label), 'الوحدة'], rows: all.sorted.map((r) => [...stockCols.map((c) => c.val(r)), r.unit ?? '']) },
      { title: 'حركة المخزون خلال الفترة', headers: moveCols.map((c) => c.label), rows: mv.sorted.map((r) => moveCols.map((c) => c.val(r))) },
      { title: 'الحركة حسب السبب', headers: ['السبب', 'وارد', 'صادر', 'عدد الحركات'], rows: reasons.map((r) => [REASON[r.reason] ?? r.reason, r.in_qty, r.out_qty, r.moves]) },
    ])

  return (
    <>
      <div className="rp-filters"><ExportBar onCsv={exportCsv} disabled={!data} /></div>
      <State loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <div className="kp">
              <Kpi label="قيمة المخزون (qty × avg_cost)" value={f(sum(items, (i) => i.value))} />
              <Kpi label="عدد الأصناف" value={fmtInt(items.length)} />
              <Kpi label="تنبيهات (≤ الحد الأدنى)" value={fmtInt(low.length)} neg={low.length > 0} />
            </div>

            <Section title="قيمة المخزون لكل فرع" note="لقطة حالية للمخزون (لا تتأثر بالفترة). يشمل الخامات والمنتجات المُتتبَّع مخزونها.">
              <DataTable cols={bCols} rows={bs.sorted} sort={bs.sort} onSort={bs.onSort} rowKey={(r) => r.id} empty="لا يوجد مخزون مسجَّل" />
            </Section>

            <Section title="تنبيهات المخزون">
              <DataTable cols={stockCols} rows={lows.sorted} sort={lows.sort} onSort={lows.onSort} rowKey={(r, i) => r.branch_id + r.kind + r.item_id + i} totals={false} empty="لا توجد أصناف تحت الحد الأدنى 👍" rowClass={() => 'rp-low'} />
            </Section>

            <Section title="حركة المخزون خلال الفترة (أكثر حركة)">
              <DataTable cols={moveCols} rows={mv.sorted} sort={mv.sort} onSort={mv.onSort} rowKey={(r, i) => r.kind + r.item_id + i} empty="لا توجد حركات في هذه الفترة" />
              {reasons.length > 0 && (
                <p className="mu small" style={{ marginTop: 8 }}>
                  حسب السبب: {reasons.map((r) => `${REASON[r.reason] ?? r.reason} (${fmtInt(r.moves)})`).join(' · ')}
                </p>
              )}
            </Section>

            <Section title="كل الأصناف">
              <DataTable cols={stockCols} rows={all.sorted} sort={all.sort} onSort={all.onSort} rowKey={(r, i) => r.branch_id + r.kind + r.item_id + i} empty="لا يوجد مخزون مسجَّل" rowClass={(r) => (r.low ? 'rp-low' : undefined)} />
            </Section>
          </>
        )}
      </State>
    </>
  )
}
