// Bitta kunni tanlash: tayyor tugmalar + kalendar. Qiymat 'yyyy-oo-kk'.
import { daysAgoISO, shiftISO, todayISO } from '../lib/dateRange';

export default function DayPick({ value, onChange }) {
  const today = todayISO();
  return (
    <div className="drf">
      <span>Qaysi kun</span>
      {[['Bugun', today], ['Kecha', daysAgoISO(1)], ['Bir hafta oldin', daysAgoISO(7)]].map(([l, d]) => <button key={l} type="button" className={value === d ? 'on' : ''} onClick={() => onChange(d)}>{l}</button>)}
      <div>
        <button type="button" aria-label="Oldingi kun" onClick={() => onChange(shiftISO(value, -1))}>‹</button>
        <input type="date" aria-label="Kun" value={value} max={today} onChange={e => e.target.value && onChange(e.target.value)} />
        <button type="button" aria-label="Keyingi kun" disabled={value >= today} onClick={() => onChange(shiftISO(value, 1))}>›</button>
      </div>
    </div>
  );
}
