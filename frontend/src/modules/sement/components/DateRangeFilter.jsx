/**
 * DateRangeFilter — qayta ishlatiladigan "sanadan–sanagacha" filtri.
 * Props: value { from, to } ('yyyy-oo-kk'), onChange(range), label.
 */
import { todayISO, daysAgoISO, isEmptyRange } from '../lib/dateRange';

export default function DateRangeFilter({ value = { from: '', to: '' }, onChange, label = 'Qaysi kunlar' }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const today = todayISO();
  const month = `${today.slice(0, 7)}-01`;
  const QUICK = [['Hammasi', '', ''], ['Bugun', today, today], ['7 kun', daysAgoISO(6), today], ['Shu oy', month, today], ['30 kun', daysAgoISO(29), today]];
  const on = isEmptyRange(value) ? 0 : QUICK.findIndex(([, f, t], i) => i > 0 && value.from === f && value.to === t);

  return (
    <div className="drf">
      <span>{label}</span>
      {QUICK.map(([l, from, to], i) => <button key={l} type="button" className={on === i ? 'on' : ''} onClick={() => onChange({ from, to })}>{l}</button>)}
      <div>
        <input type="date" aria-label="Qaysi kundan" value={value.from || ''} max={value.to || undefined} onChange={e => set({ from: e.target.value })} />
        <span>dan</span>
        <input type="date" aria-label="Qaysi kungacha" value={value.to || ''} min={value.from || undefined} onChange={e => set({ to: e.target.value })} />
        <span>gacha</span>
      </div>
    </div>
  );
}
