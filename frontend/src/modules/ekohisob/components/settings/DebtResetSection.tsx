import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import ekoApi from '../../lib/ekoApi'
import { errMsg } from '../../lib/ekoErrors'
import { Card, CardHeader, CardBody, Field, Input, Button, Banner, useConfirm, f } from '../../ui'

interface Preview {
  startMonth: string
  total: number
  entities: number
  rows: { entityId: string; name: string; district: string; amount: number }[]
}
interface HistoryRow {
  id: string; startMonth: string; totalAmount: number; entityCount: number
  createdByName: string | null; createdAt: string; undoneAt: string | null
}

const RESET_PHRASE = 'QARZNI NOLDAN BOSHLASH'
const UNDO_PHRASE = 'QARZNI QAYTARISH'

function nextMonth(): string {
  const d = new Date()
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`
}

export default function DebtResetSection() {
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [month, setMonth] = useState(nextMonth)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [phrase, setPhrase] = useState('')
  const [total, setTotal] = useState('')
  const [password, setPassword] = useState('')
  const [undoId, setUndoId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const history = useQuery<HistoryRow[]>({
    queryKey: ['eko', 'settings', 'debt-reset'],
    queryFn: async () => (await ekoApi.get('/settings/debt-reset')).data.data,
  })
  const lastActive = history.data?.find(r => !r.undoneAt)

  function clearSecrets() { setPhrase(''); setTotal(''); setPassword('') }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try { await action() } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }

  const loadPreview = () => run(async () => {
    setUndoId(null)
    clearSecrets()
    setPreview((await ekoApi.get('/settings/debt-reset/preview', { params: { startMonth: month }, timeout: 60_000 })).data.data)
  })

  const download = () => run(async () => {
    const res = await ekoApi.get('/settings/debt-reset/export.xlsx', { params: { startMonth: month }, responseType: 'blob', timeout: 60_000 })
    const url = URL.createObjectURL(new Blob([res.data]))
    const a = document.createElement('a')
    a.href = url
    a.download = `qarz_${month}_gacha.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  })

  async function reset() {
    if (!preview) return
    const ok = await confirm({
      title: 'Qarz noldan boshlansinmi?',
      message: `${preview.entities} ta tashkilotdan jami ${f.money(preview.total)} qarz hisobdan chiqariladi.`,
      confirmLabel: 'Ha, noldan boshlash',
    })
    if (!ok) return
    await run(async () => {
      await ekoApi.post('/settings/debt-reset',
        { startMonth: preview.startMonth, confirmPhrase: phrase, confirmTotal: total, password }, { timeout: 150_000 })
      toast.success('Qarz noldan boshlandi')
      setPreview(null)
      clearSecrets()
      qc.invalidateQueries({ queryKey: ['eko'] })
    })
  }

  const undo = (id: string) => run(async () => {
    const res = await ekoApi.post(`/settings/debt-reset/${id}/undo`, { confirmPhrase: phrase, password }, { timeout: 150_000 })
    const { skipped } = res.data.data
    toast.success(skipped ? `Qaytarildi. ${skipped} ta yozuv keyin o'zgargani uchun tegilmadi.` : 'Qarz qaytarildi')
    setUndoId(null)
    clearSecrets()
    qc.invalidateQueries({ queryKey: ['eko'] })
  })

  const passwordField = (
    <Field label="Parolingiz">
      <Input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
    </Field>
  )

  return (
    <Card flush>
      <CardHeader
        title="Qarzni noldan boshlash"
        hint="Tanlangan oydan oldingi to'lanmagan qarz hisobdan chiqariladi. Tashkilotlar, to'lovlar va kvitansiyalar o'chmaydi."
      />
      <CardBody className="space-y-4">
        <Banner tone="warn">Bu barcha tashkilotlarning eski qarziga ta'sir qiladi. Avval hisobotni Excel'da saqlab oling.</Banner>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Hisob qaysi oydan boshlansin">
            <Input type="month" value={month} onChange={e => { setMonth(e.target.value); setPreview(null) }} />
          </Field>
          <Button loading={busy} disabled={!month} onClick={loadPreview}>Hisobotni ko'rish</Button>
        </div>

        {preview && preview.total === 0 && <p className="eko-text-sm text-eko-muted">Bu oydan oldin qarz yo'q.</p>}
        {preview && preview.total > 0 && (
          <div className="space-y-3">
            <p className="eko-text-base text-eko-text">
              <b>{preview.entities}</b> ta tashkilot, jami <b>{f.money(preview.total)}</b> hisobdan chiqadi.
            </p>
            <ul className="max-h-64 overflow-auto divide-y divide-eko-line border border-eko-line rounded-eko-lg">
              {preview.rows.map(r => (
                <li key={r.entityId} className="flex justify-between gap-3 px-3 py-2 eko-text-sm">
                  <span>{r.name}<span className="text-eko-muted"> · {r.district}</span></span>
                  <span className="eko-num whitespace-nowrap">{f.num(r.amount)}</span>
                </li>
              ))}
            </ul>
            <Button size="sm" disabled={busy} onClick={download}>Excel'ga saqlash</Button>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={`Yozing: ${RESET_PHRASE}`} className="sm:col-span-2">
                <Input value={phrase} autoComplete="off" onChange={e => setPhrase(e.target.value)} />
              </Field>
              <Field label="O'chadigan jami summani yozing">
                <Input value={total} inputMode="numeric" autoComplete="off" onChange={e => setTotal(e.target.value)} />
              </Field>
              {passwordField}
            </div>
            <Button variant="primary" loading={busy} onClick={reset}
              disabled={phrase.trim() !== RESET_PHRASE || Number(total.replace(/\s/g, '')) !== preview.total || !password}>
              Qarzni noldan boshlash
            </Button>
          </div>
        )}

        {!!history.data?.length && (
          <div className="space-y-2">
            <h3 className="eko-text-base font-medium text-eko-text">Tarix</h3>
            {history.data.map(r => (
              <div key={r.id} className="border border-eko-line rounded-eko-lg p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="eko-text-sm text-eko-text">
                    {f.monthLabel(r.startMonth)} dan · {r.entityCount} ta tashkilot · {f.money(r.totalAmount)}
                    <span className="text-eko-muted"> · {r.createdByName ?? ''} {new Date(r.createdAt).toLocaleDateString('ru-RU')}</span>
                    {r.undoneAt && <span className="text-eko-muted"> · bekor qilingan</span>}
                  </p>
                  {r.id === lastActive?.id && (
                    <Button size="sm" onClick={() => { clearSecrets(); setPreview(null); setUndoId(undoId === r.id ? null : r.id) }}>
                      Bekor qilish
                    </Button>
                  )}
                </div>
                {undoId === r.id && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={`Yozing: ${UNDO_PHRASE}`}>
                      <Input value={phrase} autoComplete="off" onChange={e => setPhrase(e.target.value)} />
                    </Field>
                    {passwordField}
                    <Button loading={busy} disabled={phrase.trim() !== UNDO_PHRASE || !password} onClick={() => undo(r.id)}>
                      Qarzni qaytarish
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  )
}
