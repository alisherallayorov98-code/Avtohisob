import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Truck, Plus, Download, Pencil, Trash2, Wrench, UserRound, AlertTriangle, Search, Building2, Container } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { tons, fmtDay, uzToday, CARGO_TYPE } from '../lib/format'
import { Card, PageHeader, Button, Badge, Input, Select, Field, Modal, Empty, Spinner, Plate, Confirm, Toggle, Segmented, cx } from '../ui/kit'
import { useBuxCan } from '../BuxApp'
import { useCompanies } from '../ui/Companies'
import AttachVehiclesModal from './AttachVehiclesModal'

export interface Vehicle {
  id: string; plateNumber: string; vehicleModel: string | null; trailerPlate: string | null; trailerModel: string | null
  driverName: string | null; driverPinfl: string | null; driverPhone: string | null; maxCapacity: number; maxDailyTrips: number
  cargoType: string; ownerType: string; customerTin: string | null; carrierName: string | null; carrierTin: string | null
  isActive: boolean; pausedUntil: string | null; sourceVehicleId: string | null
  didoxBlocked?: string | null; didoxBlockedAt?: string | null
  alsoIn?: string[]
}

const CARGO_BADGE: Record<string, string> = {
  any: 'bg-slate-100 text-slate-600 ring-slate-200', bag: 'bg-amber-50 text-amber-700 ring-amber-200', bulk: 'bg-sky-50 text-sky-700 ring-sky-200',
}

export default function VehiclesPage() {
  const qc = useQueryClient()
  const manage = useBuxCan()('ettn.manage')
  const [edit, setEdit] = useState<Partial<Vehicle> | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const companies = useCompanies().data
  const others = companies?.companies.filter(c => c.id !== companies.currentId) || []
  const [del, setDel] = useState<Vehicle | null>(null)
  const [q, setQ] = useState('')
  const today = uzToday()
  const { data = [], isLoading } = useQuery<Vehicle[]>({ queryKey: ['bux', 'vehicles'], queryFn: async () => (await buxApi.get('/vehicles')).data.data })
  // TTY nazoratidan "Mashinani tuzatish" — ?edit=<id> bilan to'g'ridan-to'g'ri tahrirlash oynasi
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    const id = params.get('edit')
    if (!id || !data.length) return
    const v = data.find(x => x.id === id)
    if (v) setEdit(v)
    setParams({}, { replace: true })
  }, [data, params]) // eslint-disable-line
  const list = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/\s+/g, '')
    return s ? data.filter(v => [v.plateNumber, v.driverName, v.vehicleModel].some(x => String(x || '').toLowerCase().replace(/\s+/g, '').includes(s))) : data
  }, [data, q])
  const ready = data.filter(v => v.isActive && !v.didoxBlocked && !(v.pausedUntil && v.pausedUntil >= today))
  async function clearBlock(v: Vehicle) {
    try { await buxApi.put(`/vehicles/${v.id}`, { clearDidoxBlock: true }); toast.success(`${v.plateNumber} yana taqsimotda`); qc.invalidateQueries({ queryKey: ['bux'] }) }
    catch (err) { toast.error(errMsg(err)) }
  }
  const totalCap = ready.reduce((s, v) => s + v.maxCapacity * v.maxDailyTrips, 0)

  async function doDelete() {
    try { await buxApi.delete(`/vehicles/${del!.id}`); toast.success("Mashina o'chirildi"); setDel(null); qc.invalidateQueries({ queryKey: ['bux'] }) }
    catch (err) { toast.error(errMsg(err)) }
  }

  return (
    <div className="bux-rise">
      <PageHeader title="Mashinalar" icon={<Truck className="w-5 h-5" />}
        subtitle={data.length ? <>Tayyor: <b className="text-slate-700">{ready.length}</b> / {data.length} · kunlik imkoniyat ≈ <b className="text-slate-700">{tons(totalCap, 0)} t</b></> : 'Yuk tashuvchi mashinalar va haydovchilar'}
        actions={manage && <>
          {others.length > 0 && <Button icon={<Building2 className="w-4 h-4" />} onClick={() => setAttachOpen(true)}>Boshqa korxonadan biriktirish</Button>}
          <Button icon={<Download className="w-4 h-4" />} onClick={() => setImportOpen(true)}>AutoHisob'dan import</Button>
          <Button variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setEdit({})}>Mashina qo'shish</Button>
        </>} />

      {isLoading ? <Spinner /> : data.length === 0 ? (
        <Card><Empty icon={<Truck className="w-6 h-6" />} title="Mashinalar hali yo'q" text="Mashinani qo'lda qo'shing yoki AutoHisob avtoparkidan bir necha bosishda import qiling."
          action={manage && <Button variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setEdit({})}>Mashina qo'shish</Button>} /></Card>
      ) : (
        <>
          <div className="relative max-w-sm mb-4">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Raqam, haydovchi, model…" className="pl-9 bg-white" />
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {list.map(v => {
              const repair = v.pausedUntil && v.pausedUntil >= today
              return (
                <Card key={v.id} className={cx('p-4 group transition-shadow hover:shadow-lg', !v.isActive && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Plate value={v.plateNumber} />
                      <p className="text-sm text-slate-600 mt-2 truncate">{v.vehicleModel || 'Model kiritilmagan'}{v.trailerPlate ? <span className="text-slate-400"> · tirkama {v.trailerPlate}</span> : ''}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-lg font-semibold text-slate-900 tabular-nums leading-none">{tons(v.maxCapacity)} <span className="text-xs font-normal text-slate-400">t</span></p>
                      <p className="text-xs text-slate-500 mt-1">kuniga {v.maxDailyTrips} reys</p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2 text-sm">
                    <UserRound className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-slate-700 truncate">{v.driverName || <span className="text-slate-400">Haydovchi yo'q</span>}</span>
                    {!v.driverPinfl && <span title="JShShIR kiritilmagan — ETTN uchun shart" className="ml-auto inline-flex items-center gap-1 text-xs text-amber-600"><AlertTriangle className="w-3.5 h-3.5" /> JShShIR</span>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Badge className={CARGO_BADGE[v.cargoType]}>{CARGO_TYPE[v.cargoType]}</Badge>
                    {v.ownerType === 'third_party' && <Badge className="bg-violet-50 text-violet-700 ring-violet-200"><Building2 className="w-3 h-3" /> Yollangan{v.carrierName ? `: ${v.carrierName}` : ''}</Badge>}
                    {v.customerTin && <Badge className="bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200">Mijoz mashinasi · {v.customerTin}</Badge>}
                    {!!v.alsoIn?.length && <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-200">Yana: {v.alsoIn.join(', ')}</Badge>}
                    {repair && <Badge className="bg-rose-50 text-rose-700 ring-rose-200"><Wrench className="w-3 h-3" /> Ta'mirda: {fmtDay(v.pausedUntil)} gacha</Badge>}
                    {!v.isActive && <Badge>Faol emas</Badge>}
                  </div>
                  {v.didoxBlocked && (
                    <div className="mt-2 rounded-xl bg-rose-50 ring-1 ring-rose-200 px-3 py-2 text-xs text-rose-800">
                      <p><b>Didox rad etgan</b> — taqsimotga kirmaydi: {v.didoxBlocked}</p>
                      <p className="text-rose-600 mt-0.5">Raqam/model/haydovchi/tashuvchini tuzatib saqlasangiz belgi o'zi olinadi.</p>
                      {manage && <button className="mt-1 font-medium text-indigo-600 hover:text-indigo-800" onClick={() => clearBlock(v)}>Belgini olish (ma'lumot to'g'ri)</button>}
                    </div>
                  )}
                  {manage && (
                    <div className="mt-3 pt-3 border-t border-slate-100 flex justify-end gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                      <Button size="sm" variant="ghost" icon={<Pencil className="w-3.5 h-3.5" />} onClick={() => setEdit(v)}>Tahrirlash</Button>
                      <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setDel(v)} />
                    </div>
                  )}
                </Card>
              )
            })}
          </div>
        </>
      )}

      {edit && <VehicleModal vehicle={edit} onClose={() => setEdit(null)} />}
      {attachOpen && <AttachVehiclesModal sources={others} current={companies?.companies.find(c => c.id === companies.currentId)} onClose={() => setAttachOpen(false)} />}
      {importOpen && <FleetImportModal onClose={() => setImportOpen(false)} />}
      <Confirm open={!!del} danger title="Mashinani o'chirish" confirmText="O'chirish" onClose={() => setDel(null)} onConfirm={doDelete}
        text={<><b>{del?.plateNumber}</b> {del?.alsoIn?.length ? 'faqat shu korxona' : ''} ro'yxatidan o'chiriladi. Reyslar tarixi va hisobotlar saqlanib qoladi.</>} />
    </div>
  )
}

function VehicleModal({ vehicle, onClose }: { vehicle: Partial<Vehicle>; onClose: () => void }) {
  const qc = useQueryClient()
  const [f, setF] = useState({
    plateNumber: vehicle.plateNumber || '', vehicleModel: vehicle.vehicleModel || '', trailerPlate: vehicle.trailerPlate || '', trailerModel: vehicle.trailerModel || '',
    driverName: vehicle.driverName || '', driverPinfl: vehicle.driverPinfl || '', driverPhone: vehicle.driverPhone || '',
    maxCapacity: vehicle.maxCapacity ? String(vehicle.maxCapacity) : '', maxDailyTrips: String(vehicle.maxDailyTrips || 2),
    cargoType: vehicle.cargoType || 'any', ownerType: vehicle.ownerType || 'own', customerTin: vehicle.customerTin || '',
    carrierName: vehicle.carrierName || '', carrierTin: vehicle.carrierTin || '', isActive: vehicle.isActive !== false, pausedUntil: vehicle.pausedUntil || '',
  })
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f, v: any) => setF(x => ({ ...x, [k]: v }))

  async function save() {
    setSaving(true)
    try {
      const body = { ...f, maxCapacity: Number(f.maxCapacity), maxDailyTrips: Number(f.maxDailyTrips), pausedUntil: f.pausedUntil || null }
      if (vehicle.id) await buxApi.put(`/vehicles/${vehicle.id}`, body)
      else await buxApi.post('/vehicles', body)
      toast.success('Saqlandi'); qc.invalidateQueries({ queryKey: ['bux'] }); onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }

  const H = ({ children }: { children: React.ReactNode }) => <p className="sm:col-span-2 text-xs font-semibold uppercase tracking-wider text-slate-400 pt-2">{children}</p>
  return (
    <Modal open onClose={onClose} size="lg" title={vehicle.id ? `Mashina ${vehicle.plateNumber}` : "Yangi mashina"}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" loading={saving} onClick={save}>Saqlash</Button></>}>
      {!!vehicle.alsoIn?.length && <p className="mb-4 rounded-xl bg-indigo-50 ring-1 ring-indigo-100 px-3 py-2 text-sm text-indigo-800">Bu mashina {vehicle.alsoIn.join(', ')} ro'yxatida ham bor. Raqam, model, tirkama, haydovchi, sig'im, yuk turi va ta'mir sanasi u yerda ham o'zgaradi. Egasi, reys limiti va faolligi — faqat shu korxonada.</p>}
      <div className="grid sm:grid-cols-2 gap-4">
        <H>Mashina</H>
        <Field label="Davlat raqami"><Input value={f.plateNumber} onChange={e => set('plateNumber', e.target.value.toUpperCase())} placeholder="01A123BC" /></Field>
        <Field label="Model"><Input value={f.vehicleModel} onChange={e => set('vehicleModel', e.target.value)} placeholder="Shacman X3000" /></Field>
        <Field label="Tirkama raqami"><Input value={f.trailerPlate} onChange={e => set('trailerPlate', e.target.value.toUpperCase())} placeholder="ixtiyoriy" /></Field>
        <Field label="Tirkama modeli"><Input value={f.trailerModel} onChange={e => set('trailerModel', e.target.value)} placeholder="ixtiyoriy" /></Field>
        <Field label="Yuk sig'imi (tonna)"><Input type="number" step="0.001" value={f.maxCapacity} onChange={e => set('maxCapacity', e.target.value)} placeholder="30" /></Field>
        <Field label="Kunlik reys limiti"><Input type="number" min={1} max={20} value={f.maxDailyTrips} onChange={e => set('maxDailyTrips', e.target.value)} /></Field>
        <Field label="Qanday yuk tashiydi" className="sm:col-span-2">
          <Segmented value={f.cargoType} onChange={v => set('cargoType', v)} options={[
            { value: 'any', label: 'Har qanday' }, { value: 'bag', label: 'Faqat qopli' }, { value: 'bulk', label: <span className="inline-flex items-center gap-1.5"><Container className="w-3.5 h-3.5" /> Sementovoz</span> },
          ]} />
        </Field>

        <H>Haydovchi</H>
        <Field label="F.I.Sh."><Input value={f.driverName} onChange={e => set('driverName', e.target.value)} /></Field>
        <Field label="Telefon"><Input value={f.driverPhone} onChange={e => set('driverPhone', e.target.value)} placeholder="+998" /></Field>
        <Field label="JShShIR (14 raqam)" hint="ETTN uchun majburiy" error={f.driverPinfl && f.driverPinfl.length !== 14 ? `${f.driverPinfl.length}/14` : null}>
          <Input value={f.driverPinfl} onChange={e => set('driverPinfl', e.target.value.replace(/\D/g, '').slice(0, 14))} inputMode="numeric" className="tabular-nums" />
        </Field>

        <H>Egalik va holat</H>
        <Field label="Egasi">
          <Select value={f.ownerType} onChange={e => set('ownerType', e.target.value)}>
            <option value="own">O'zimizniki (korxona balansida)</option>
            <option value="third_party">Yollangan (boshqa egasi bor) — km narxi qo'yiladi</option>
          </Select>
        </Field>
        <Field label="Mijozning o'z mashinasi" hint="STIR kiritilsa — faqat shu mijoz yukiga ishlatiladi">
          <Input value={f.customerTin} onChange={e => set('customerTin', e.target.value.replace(/\D/g, '').slice(0, 14))} placeholder="mijoz STIR (ixtiyoriy)" />
        </Field>
        {f.ownerType === 'third_party' && <>
          <Field label="Tashuvchi nomi"><Input value={f.carrierName} onChange={e => set('carrierName', e.target.value)} /></Field>
          <Field label="Tashuvchi STIR"><Input value={f.carrierTin} onChange={e => set('carrierTin', e.target.value.replace(/\D/g, '').slice(0, 14))} /></Field>
        </>}
        <Field label="Ta'mirda (shu sanagacha)" hint="Bo'sh — ishlayapti">
          <div className="flex gap-2">
            <Input type="date" value={f.pausedUntil} onChange={e => set('pausedUntil', e.target.value)} />
            {f.pausedUntil && <Button variant="ghost" onClick={() => set('pausedUntil', '')}>Tozalash</Button>}
          </div>
        </Field>
        <div className="flex items-end pb-2"><Toggle checked={f.isActive} onChange={v => set('isActive', v)} label="Faol (taqsimotda qatnashadi)" /></div>
      </div>
    </Modal>
  )
}

function FleetImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const { data = [], isLoading } = useQuery<any[]>({ queryKey: ['bux', 'fleet'], queryFn: async () => (await buxApi.get('/vehicles/fleet')).data.data })
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [cap, setCap] = useState('30')
  const [cargo, setCargo] = useState('any')
  const [saving, setSaving] = useState(false)
  const avail = data.filter(v => !v.alreadyAdded)

  async function doImport() {
    setSaving(true)
    try {
      const res = await buxApi.post('/vehicles/import-fleet', { vehicleIds: [...sel], maxCapacity: Number(cap), cargoType: cargo })
      toast.success(res.data.message); qc.invalidateQueries({ queryKey: ['bux'] }); onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} size="lg" title="AutoHisob avtoparkidan import" subtitle="Tanlangan mashinalar ETTN ro'yxatiga qo'shiladi; haydovchi JShShIR'ini keyin kiriting"
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" disabled={!sel.size} loading={saving} onClick={doImport}>{sel.size || ''} ta mashinani qo'shish</Button></>}>
      {isLoading ? <Spinner /> : data.length === 0 ? <Empty title="Avtoparkda mashina topilmadi" text="Bu hisob AutoHisob tashkilotiga bog'lanmagan bo'lishi mumkin." /> : (
        <>
          <div className="grid sm:grid-cols-2 gap-3 mb-4">
            <Field label="Yuk sig'imi (hammasiga, tonna)"><Input type="number" value={cap} onChange={e => setCap(e.target.value)} /></Field>
            <Field label="Yuk turi"><Select value={cargo} onChange={e => setCargo(e.target.value)}><option value="any">Har qanday</option><option value="bag">Faqat qopli</option><option value="bulk">Sementovoz</option></Select></Field>
          </div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm text-slate-600">{avail.length} ta qo'shilmagan mashina</p>
            <button className="text-sm text-indigo-600 hover:underline" onClick={() => setSel(sel.size === avail.length ? new Set() : new Set(avail.map(v => v.id)))}>{sel.size === avail.length ? 'Hech birini' : 'Hammasini'} tanlash</button>
          </div>
          <div className="rounded-xl ring-1 ring-slate-200 divide-y divide-slate-100 max-h-[50vh] overflow-y-auto bux-scroll">
            {data.map(v => (
              <label key={v.id} className={cx('flex items-center gap-3 px-3 py-2.5 text-sm', v.alreadyAdded ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50')}>
                <input type="checkbox" className="accent-indigo-600" disabled={v.alreadyAdded} checked={sel.has(v.id)}
                  onChange={() => setSel(s => { const n = new Set(s); n.has(v.id) ? n.delete(v.id) : n.add(v.id); return n })} />
                <Plate value={v.plateNumber} small />
                <span className="text-slate-700 truncate flex-1">{v.model}</span>
                <span className="text-xs text-slate-400 truncate max-w-[160px]">{v.branchName}</span>
                {v.alreadyAdded && <Badge>qo'shilgan</Badge>}
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
