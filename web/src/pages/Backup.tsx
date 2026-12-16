import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { useToast } from '../toast/ToastContext'
import { PageHeader } from '../components/PageHeader'
import { Modal } from '../components/Modal'
import {
  BACKUP_TABLES, TABLE_LABELS, exportBackup, getLastBackup, importBackup, parseBackup,
  type BackupFile, type ImportMode, type ImportResult,
} from '../lib/backupApi'

const CONFIRM_WORD = 'استبدال'

type Picked = { name: string; file: BackupFile; counts: Record<string, number> }

export default function Backup() {
  const { membership } = useAuth()
  const orgId = membership?.org_id
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)

  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState('')
  const [exportMsg, setExportMsg] = useState('')

  const [picked, setPicked] = useState<Picked | null>(null)
  const [pickMsg, setPickMsg] = useState('')
  const [mode, setMode] = useState<ImportMode>('add')
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)
  const [importMsg, setImportMsg] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)

  const doExport = async () => {
    if (!orgId || exporting) return
    setExporting(true)
    setExportMsg('')
    try {
      const r = await exportBackup(orgId, (done, total, label) =>
        setProgress(label ? `جارٍ قراءة ${label} (${done + 1}/${total})…` : 'جارٍ تجهيز الملف…'))
      const rows = Object.values(r.counts).reduce((a, b) => a + b, 0)
      toast(`تم تنزيل ${r.filename} (${rows} صف)`)
    } catch (err) {
      setExportMsg(err instanceof Error ? err.message : 'تعذّر إنشاء النسخة الاحتياطية.')
    } finally {
      setExporting(false)
      setProgress('')
    }
  }

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !orgId) return
    setPickMsg('')
    const parsed = parseBackup(await file.text(), orgId)
    if (!parsed.ok) {
      setPickMsg(parsed.message)
      return
    }
    setMode('add')
    setConfirmText('')
    setImportMsg('')
    setResult(null)
    setPicked({ name: file.name, file: parsed.file, counts: parsed.counts })
  }

  const closeModal = () => {
    if (busy) return
    setPicked(null)
    setResult(null)
  }

  const doImport = async () => {
    if (!picked || busy) return
    if (mode === 'replace' && confirmText.trim() !== CONFIRM_WORD) {
      setImportMsg(`اكتب كلمة «${CONFIRM_WORD}» للتأكيد.`)
      return
    }
    setBusy(true)
    setImportMsg('')
    const res = await importBackup(picked.file, mode)
    setBusy(false)
    if (!res.ok) {
      setImportMsg(res.message)
      return
    }
    setResult(res.result)
  }

  const inserted = result ? Object.values(result.inserted).reduce((a, b) => a + b, 0) : 0
  const skipped = result ? Object.values(result.skipped).reduce((a, b) => a + b, 0) : 0

  return (
    <div className="page">
      <PageHeader title="النسخ الاحتياطي" />

      <div className="card" style={{ padding: 16, marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>تصدير نسخة احتياطية</h3>
        <p className="mu">
          ملف JSON واحد بكل بيانات المؤسسة: الفروع والأصناف والوصفات والأسعار والمخزون والفواتير والمشتريات
          والمصروفات والورديات وحركات المخزون. لا يحتوي على الأرقام السرية (PIN). يتضمن تكلفة الأصناف
          المسجلة في الفواتير، فاحفظه في مكان آمن.
        </p>
        <p className="mu">
          {(() => {
            const d = getLastBackup()
            return d ? `آخر نسخة من هذا الجهاز: ${d.toLocaleString('ar-EG')}` : 'لم تؤخذ نسخة من هذا الجهاز بعد.'
          })()}
        </p>
        <button className="btn g" onClick={() => void doExport()} disabled={exporting}>
          {exporting ? progress || 'جارٍ التصدير…' : 'تصدير نسخة احتياطية'}
        </button>
        {exportMsg && <p className="alert" role="alert">{exportMsg}</p>}
      </div>

      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>استيراد من نسخة احتياطية</h3>
        <p className="mu">
          يقبل ملفات النسخ الاحتياطي الخاصة بنفس المؤسسة فقط. قبل التنفيذ سيظهر ملخص بمحتوى الملف.
        </p>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => void onPick(e)} />
        <button className="btn o" onClick={() => fileRef.current?.click()}>استيراد من نسخة احتياطية</button>
        {pickMsg && <p className="alert" role="alert">{pickMsg}</p>}
      </div>

      {picked && (
        <Modal onClose={closeModal}>
          {result ? (
            <>
              <h3>تم الاستيراد</h3>
              <p className="mu">
                {result.mode === 'replace' ? 'الوضع: استبدال كامل' : 'الوضع: إضافة'} — أُضيف {inserted} صف
                {skipped > 0 ? `، وتم تخطي ${skipped} صف (موجود مسبقًا أو غير صالح للمؤسسة)` : ''}.
              </p>
              {BACKUP_TABLES.filter((t) => t in result.inserted || t === 'memberships').map((t) => (
                <div className="sm" key={t}>
                  <span>{TABLE_LABELS[t]}</span>
                  <span>
                    {result.inserted[t] ?? 0}
                    {(result.skipped[t] ?? 0) > 0 ? ` (تخطي ${result.skipped[t]})` : ''}
                  </span>
                </div>
              ))}
              {result.mode === 'replace' && (
                <p className="mu">الأعضاء المضافون بدون رقم سري: عيّن PIN لهم من «البائعون والأجهزة».</p>
              )}
              <button className="btn g big" style={{ marginTop: 12 }} onClick={() => window.location.reload()}>
                تحديث الصفحة
              </button>
            </>
          ) : (
            <>
              <h3>استيراد نسخة احتياطية</h3>
              <p className="mu">
                {picked.name}
                {picked.file.exported_at ? ` — بتاريخ ${new Date(picked.file.exported_at).toLocaleString('ar-EG')}` : ''}
              </p>
              <div style={{ maxHeight: 180, overflowY: 'auto', marginBottom: 8 }}>
                {BACKUP_TABLES.filter((t) => t !== 'organizations').map((t) => (
                  <div className="sm" key={t}><span>{TABLE_LABELS[t]}</span><span>{picked.counts[t]}</span></div>
                ))}
              </div>

              <label>
                <input type="radio" style={{ width: 'auto' }} checked={mode === 'add'} onChange={() => setMode('add')} />
                {' '}إضافة: يُضيف الجديد فقط ويتخطى الموجود
              </label>
              <label>
                <input type="radio" style={{ width: 'auto' }} checked={mode === 'replace'} onChange={() => setMode('replace')} />
                {' '}استبدال كامل: يحذف الأصناف والفواتير والمخزون الحالية ثم يستورد الملف
              </label>

              <p className="alert" role="alert">
                {mode === 'replace'
                  ? 'تحذير شديد: سيتم حذف كل الأصناف والفواتير والمشتريات والمصروفات والورديات والمخزون الحالية ثم استبدالها بمحتوى الملف. لا يمكن التراجع. صدّر نسخة من الوضع الحالي أولًا. الفروع والأعضاء والأجهزة لا تُحذف.'
                  : 'سيتم إضافة البيانات الجديدة فقط. المخزون الحالي لا يُعاد حسابه، فاستخدم «استبدال كامل» لو تريد مطابقة الملف تمامًا.'}
              </p>

              {mode === 'replace' && (
                <>
                  <label>اكتب «{CONFIRM_WORD}» للتأكيد</label>
                  <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
                </>
              )}
              {importMsg && <p className="alert" role="alert">{importMsg}</p>}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button
                  className={mode === 'replace' ? 'btn d' : 'btn g'}
                  onClick={() => void doImport()}
                  disabled={busy || (mode === 'replace' && confirmText.trim() !== CONFIRM_WORD)}
                >
                  {busy ? 'جارٍ الاستيراد…' : mode === 'replace' ? 'استبدال كل البيانات' : 'متابعة الاستيراد'}
                </button>
                <button className="btn o" onClick={closeModal} disabled={busy}>إلغاء</button>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
