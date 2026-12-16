import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Modal } from './Modal'

type Row = { id: string; name: string; icon: string | null; sort_order: number }
type Draft = { name: string; icon: string }

type Props = { orgId: string; onClose: () => void; onChanged: () => void }

const explain = (e: { code?: string; message: string }) =>
  e.code === '42501' || e.message.includes('row-level security')
    ? 'لا توجد صلاحية لهذه العملية.'
    : e.code === '23505'
      ? 'يوجد قسم بنفس الاسم.'
      : e.message

export function CategoriesManager({ orgId, onClose, onChanged }: Props) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [newName, setNewName] = useState('')
  const [newIcon, setNewIcon] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const r = await supabase
      .from('categories')
      .select('id, name, icon, sort_order')
      .eq('org_id', orgId)
      .order('sort_order')
      .order('name')
    if (r.error) {
      setMsg('تعذّر تحميل الأقسام: ' + explain(r.error))
      return
    }
    const list = (r.data ?? []) as Row[]
    setRows(list)
    setDrafts(Object.fromEntries(list.map((c) => [c.id, { name: c.name, icon: c.icon ?? '' }])))
  }, [orgId])

  useEffect(() => { void load() }, [load])

  const setDraft = (id: string, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }))

  const add = async () => {
    const name = newName.trim()
    if (!name || busy) return setMsg('اكتب اسم القسم.')
    setBusy(true)
    setMsg('')
    const next = Math.max(0, ...(rows ?? []).map((c) => c.sort_order ?? 0)) + 1
    const r = await supabase
      .from('categories')
      .insert({ org_id: orgId, name, icon: newIcon.trim() || null, sort_order: next })
      .select('id')
    setBusy(false)
    if (r.error) return setMsg(explain(r.error))
    setNewName('')
    setNewIcon('')
    await load()
    onChanged()
  }

  const save = async (c: Row) => {
    const d = drafts[c.id]
    const name = d.name.trim()
    if (!name || busy) return setMsg('اسم القسم لا يمكن أن يكون فارغًا.')
    setBusy(true)
    setMsg('')
    const r = await supabase
      .from('categories')
      .update({ name, icon: d.icon.trim() || null })
      .eq('id', c.id)
      .select('id')
    setBusy(false)
    if (r.error) return setMsg(explain(r.error))
    if (!r.data?.length) return setMsg('لم يتم الحفظ (لا توجد صلاحية أو القسم محذوف).')
    await load()
    onChanged()
  }

  // نعيد ترقيم الكل 1..n بالترتيب الجديد، ونحدّث الصفوف التي تغيّر ترتيبها فقط
  const move = async (index: number, dir: -1 | 1) => {
    if (!rows || busy) return
    const j = index + dir
    if (j < 0 || j >= rows.length) return
    const order = [...rows]
    ;[order[index], order[j]] = [order[j], order[index]]
    setBusy(true)
    setMsg('')
    const results = await Promise.all(
      order.map((c, i) =>
        c.sort_order === i + 1
          ? Promise.resolve(null)
          : supabase.from('categories').update({ sort_order: i + 1 }).eq('id', c.id).select('id'),
      ),
    )
    setBusy(false)
    const failed = results.find((x) => x && (x.error || !x.data?.length))
    if (failed) setMsg(failed.error ? explain(failed.error) : 'لم يتم تغيير الترتيب (لا توجد صلاحية).')
    await load()
    onChanged()
  }

  const remove = async (c: Row) => {
    if (busy) return
    if (confirmId !== c.id) {
      setConfirmId(c.id)
      return
    }
    setBusy(true)
    setMsg('')
    const r = await supabase.from('categories').delete().eq('id', c.id).select('id')
    setBusy(false)
    setConfirmId(null)
    if (r.error) return setMsg(explain(r.error))
    if (!r.data?.length) return setMsg('لم يتم الحذف (لا توجد صلاحية).')
    await load()
    onChanged()
  }

  return (
    <Modal onClose={() => { if (!busy) onClose() }}>
      <h3>إدارة الأقسام</h3>
      <p className="mu">حذف القسم لا يحذف أصنافه، لكنها تصبح «بدون قسم».</p>

      {!rows ? (
        <p className="mu">جارٍ التحميل…</p>
      ) : (
        <div style={{ maxHeight: 320, overflowY: 'auto' }}>
          {rows.length === 0 && <p className="mu">لا توجد أقسام بعد.</p>}
          {rows.map((c, i) => {
            const d = drafts[c.id] ?? { name: c.name, icon: c.icon ?? '' }
            const changed = d.name !== c.name || d.icon !== (c.icon ?? '')
            return (
              <div key={c.id} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                <input
                  aria-label="أيقونة" style={{ width: 52, textAlign: 'center' }} maxLength={4}
                  value={d.icon} onChange={(e) => setDraft(c.id, { icon: e.target.value })}
                />
                <input
                  aria-label="اسم القسم" style={{ flex: 1, minWidth: 110 }} maxLength={60}
                  value={d.name} onChange={(e) => setDraft(c.id, { name: e.target.value })}
                />
                <button className="btn s o" type="button" disabled={busy || i === 0} onClick={() => void move(i, -1)} aria-label="للأعلى">↑</button>
                <button className="btn s o" type="button" disabled={busy || i === rows.length - 1} onClick={() => void move(i, 1)} aria-label="للأسفل">↓</button>
                {changed && <button className="btn s g" type="button" disabled={busy} onClick={() => void save(c)}>حفظ</button>}
                <button className="btn s d" type="button" disabled={busy} onClick={() => void remove(c)}>
                  {confirmId === c.id ? 'تأكيد الحذف' : 'حذف'}
                </button>
              </div>
            )
          })}
        </div>
      )}

      <hr />
      <label>قسم جديد</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input aria-label="أيقونة" placeholder="🍔" style={{ width: 52, textAlign: 'center' }} maxLength={4} value={newIcon} onChange={(e) => setNewIcon(e.target.value)} />
        <input aria-label="اسم القسم الجديد" placeholder="اسم القسم" style={{ flex: 1 }} maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="btn g" type="button" disabled={busy} onClick={() => void add()}>إضافة</button>
      </div>

      {msg && <p className="alert" role="alert">{msg}</p>}
      <button className="btn o big" style={{ marginTop: 12 }} disabled={busy} onClick={onClose}>إغلاق</button>
    </Modal>
  )
}
