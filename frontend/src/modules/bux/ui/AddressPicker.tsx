import { SOATO } from '../lib/format'
import { Input, Select, cx } from './kit'

/** Elektron TTY manzili — 4 ta majburiy maydon: viloyat, tuman, ko'cha, uy. addressText = "ko'cha, uy" (ko'rsatish uchun) */
export interface Address { oblastCode: string; rayonCode: string; addressText: string; street?: string; house?: string }

export const emptyAddress = (): Address => ({ oblastCode: '1726', rayonCode: '', addressText: '', street: '', house: '' })

const noComma = (s: string) => s.replace(/[,;]/g, ' ')
export const streetHouseText = (street?: string, house?: string) => [String(street || '').trim(), String(house || '').trim()].filter(Boolean).join(', ')

/** Viloyat → tuman (SOATO) + ko'cha + uy */
export default function AddressPicker({ value, onChange, compact }: { value: Address; onChange: (a: Address) => void; compact?: boolean }) {
  const region = SOATO.find(r => r.code === value.oblastCode)
  const street = value.street ?? '', house = value.house ?? ''
  const setSH = (patch: { street?: string; house?: string }) => {
    const next = { street, house, ...patch }
    onChange({ ...value, ...next, addressText: streetHouseText(next.street, next.house) })
  }
  const miss = (v: string) => (!v.trim() ? 'ring-amber-300 bg-amber-50/40' : '')
  return (
    <div className={cx('grid gap-2', compact ? 'sm:grid-cols-[1fr_1fr_1.5fr_90px]' : 'sm:grid-cols-[1fr_1fr]')}>
      <Select value={value.oblastCode} onChange={e => onChange({ ...value, oblastCode: e.target.value, rayonCode: '' })} title="Viloyat">
        {SOATO.map(r => <option key={r.code} value={r.code}>{r.name}</option>)}
      </Select>
      <Select value={value.rayonCode} onChange={e => onChange({ ...value, rayonCode: e.target.value })} className={!value.rayonCode ? 'text-slate-400' : ''} title="Tuman">
        <option value="">— tuman —</option>
        {(region?.districts || []).map(d => <option key={d.code} value={d.code}>{d.name}</option>)}
      </Select>
      <div className={cx('grid gap-2 grid-cols-[1fr_90px]', compact ? 'contents' : 'sm:col-span-2')}>
        <Input value={street} onChange={e => setSH({ street: noComma(e.target.value) })} placeholder="Ko'cha (mahalla) *" title="Ko'cha" className={miss(street)} />
        <Input value={house} onChange={e => setSH({ house: noComma(e.target.value) })} placeholder="Uy *" title="Uy raqami" className={miss(house)} />
      </div>
    </div>
  )
}
