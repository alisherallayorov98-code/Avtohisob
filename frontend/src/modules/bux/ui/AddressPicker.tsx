import { SOATO } from '../lib/format'
import { Input, Select, cx } from './kit'

export interface Address { oblastCode: string; rayonCode: string; addressText: string }

export const emptyAddress = (): Address => ({ oblastCode: '1726', rayonCode: '', addressText: '' })

/** Viloyat → tuman (SOATO) + aniq manzil */
export default function AddressPicker({ value, onChange, compact }: { value: Address; onChange: (a: Address) => void; compact?: boolean }) {
  const region = SOATO.find(r => r.code === value.oblastCode)
  return (
    <div className={cx('grid gap-2', compact ? 'sm:grid-cols-[1fr_1fr_1.6fr]' : 'sm:grid-cols-2')}>
      <Select value={value.oblastCode} onChange={e => onChange({ ...value, oblastCode: e.target.value, rayonCode: '' })}>
        {SOATO.map(r => <option key={r.code} value={r.code}>{r.name}</option>)}
      </Select>
      <Select value={value.rayonCode} onChange={e => onChange({ ...value, rayonCode: e.target.value })} className={!value.rayonCode ? 'text-slate-400' : ''}>
        <option value="">— tuman —</option>
        {(region?.districts || []).map(d => <option key={d.code} value={d.code}>{d.name}</option>)}
      </Select>
      <Input value={value.addressText} onChange={e => onChange({ ...value, addressText: e.target.value })} placeholder="Ko'cha, mahalla, obyekt nomi" className={compact ? '' : 'sm:col-span-2'} />
    </div>
  )
}
