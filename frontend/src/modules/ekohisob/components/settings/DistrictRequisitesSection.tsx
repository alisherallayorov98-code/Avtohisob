import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import ekoApi from '../../lib/ekoApi'
import { errMsg } from '../../lib/ekoErrors'
import { Card, CardHeader, CardBody, Field, Input, Button, ErrorState, SkeletonList, useConfirm } from '../../ui'
import { FIELDS } from './RequisitesSection'
import type { RequisiteKey } from './types'

type Values = Partial<Record<RequisiteKey, string | null>>
interface DistrictRow { id: string; name: string; requisites: Values | null }

const REQUIRED: RequisiteKey[] = ['orgOfficialName', 'orgStir', 'orgBankAccount']

/** Tuman (filial) alohida korxona bo'lsa — o'z rekvizitlari; aks holda umumiysi ishlatiladi. */
export default function DistrictRequisitesSection() {
  const q = useQuery<DistrictRow[]>({
    queryKey: ['eko', 'settings', 'district-requisites'],
    queryFn: async () => (await ekoApi.get('/settings/district-requisites')).data.data,
  })
  const [openId, setOpenId] = useState<string | null>(null)
  const [vals, setVals] = useState<Values>({})
  const [busy, setBusy] = useState(false)
  const confirm = useConfirm()

  function open(d: DistrictRow) {
    setOpenId(d.id)
    setVals(d.requisites ?? {})
  }

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true)
    try {
      await action()
      toast.success(message)
      setOpenId(null)
      q.refetch()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }

  async function remove(d: DistrictRow) {
    const ok = await confirm({
      title: "Tuman rekvizitini o'chirish",
      message: `${d.name} hujjatlarida yana umumiy rekvizit chiqadi.`,
      confirmLabel: "O'chirish",
    })
    if (ok) await run(() => ekoApi.delete(`/settings/district-requisites/${d.id}`), "O'chirildi")
  }

  return (
    <Card flush>
      <CardHeader
        title="Tuman rekvizitlari"
        hint="Faqat tumanda boshqa korxona ishlasa to'ldiring. Shu tumandagi tashkilotlar hujjatlariga to'liq shu rekvizit qo'yiladi."
      />
      <CardBody className="space-y-3">
        {q.isLoading && <SkeletonList rows={3} />}
        {q.isError && <ErrorState compact hint={errMsg(q.error)} onRetry={() => q.refetch()} />}
        {q.data?.length === 0 && <p className="eko-text-sm text-eko-muted">Hali tuman yo'q</p>}
        {q.data?.map(d => (
          <div key={d.id} className="border border-eko-line rounded-eko-lg p-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="eko-text-base font-medium text-eko-text">{d.name}</p>
                <p className="eko-text-xs text-eko-muted">{d.requisites?.orgOfficialName ?? 'Umumiy rekvizit ishlatiladi'}</p>
              </div>
              <Button size="sm" onClick={() => (openId === d.id ? setOpenId(null) : open(d))}>
                {openId === d.id ? 'Yopish' : d.requisites ? 'Tahrirlash' : 'Alohida kiritish'}
              </Button>
            </div>
            {openId === d.id && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  {FIELDS.map(fl => (
                    <Field key={fl.key} label={REQUIRED.includes(fl.key) ? `${fl.label} *` : fl.label}
                      className={fl.wide ? 'sm:col-span-2' : undefined}>
                      <Input value={vals[fl.key] ?? ''} placeholder={fl.placeholder}
                        onChange={(e) => setVals(v => ({ ...v, [fl.key]: e.target.value }))} />
                    </Field>
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  {d.requisites && <Button size="sm" disabled={busy} onClick={() => remove(d)}>O'chirish</Button>}
                  <Button variant="primary" size="sm" loading={busy}
                    disabled={REQUIRED.some(k => !vals[k]?.trim())}
                    onClick={() => run(() => ekoApi.put(`/settings/district-requisites/${d.id}`, vals), 'Saqlandi')}>
                    Saqlash
                  </Button>
                </div>
              </>
            )}
          </div>
        ))}
      </CardBody>
    </Card>
  )
}
