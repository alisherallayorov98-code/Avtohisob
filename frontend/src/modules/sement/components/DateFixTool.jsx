// Excel'dan olishda sana xato qo'yilgan bo'lsa, o'sha kundagi hamma qarz/avansni birdan to'g'ri kunga o'tkazadi.
// Faqat yozuv sanasi o'zgaradi: to'lovlar o'z kunida qoladi. O'zgarish "Kim nima qildi"ga tushadi.
import { useState } from 'react';
import { useData } from '../context/DataContext';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const validDate = (s) => {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
  if (!m) return false;
  const [d, mo, y] = m.slice(1).map(Number), t = new Date(y, mo - 1, d);
  return y >= 2000 && t.getMonth() === mo - 1 && t.getDate() === d;
};

export default function DateFixTool() {
  const { debtRows, advanceRows, fixRowDates } = useData();
  const [scope, setScope] = useState('both');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState('');

  const a = from.trim(), b = to.trim();
  const debts = scope !== 'advance' && a ? debtRows.filter(r => r.date === a) : [];
  const advs = scope !== 'debt' && a ? advanceRows.filter(r => r.date === a) : [];
  const total = debts.length + advs.length;
  const sum = (rows) => fmt(rows.reduce((s, r) => s + Number(r.amount || 0), 0));
  const found = [debts.length && `${debts.length} ta qarz (${sum(debts)} so'm)`, advs.length && `${advs.length} ta avans (${sum(advs)} so'm)`].filter(Boolean).join(' va ');

  const apply = (e) => {
    e.preventDefault();
    if (!validDate(b)) { alert("To'g'ri sanani 01.12.2026 kabi yozing."); return; }
    if (a === b) { alert('Ikkala sana bir xil.'); return; }
    if (!window.confirm(`${found}\n\n${a} dan ${b} ga o'tkazilsinmi?\n\nMijoz qilgan to'lovlar o'z kunida qoladi.`)) return;
    const r = fixRowDates({ scope, from: a, to: b });
    setMsg(`Tuzatildi: ${r.debts} ta qarz, ${r.advances} ta avans.`); setFrom(''); setTo('');
  };

  return (
    <form className="pg-f" onSubmit={apply}>
      <h2>Sana noto'g'ri yozilib ketdimi?</h2>
      <p className="pg-t">Bitta kundagi hamma qarz va avansni birdan to'g'ri kunga o'tkazadi.</p>
      <div className="chips">{[['both', 'Ikkalasi'], ['debt', 'Faqat qarzlar'], ['advance', 'Faqat avanslar']].map(([k, l]) => <button type="button" key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}</div>
      <div className="ld-p">
        <label>Hozir turgan xato sana<input value={from} onChange={e => { setFrom(e.target.value); setMsg(''); }} placeholder="06.07.2026" /></label>
        <label>To'g'ri sana<input value={to} onChange={e => setTo(e.target.value)} placeholder="06.08.2026" /></label>
      </div>
      {total > 0 ? <p className="ks-s">{a} kunida <b>{found}</b> bor.</p> : a.length >= 8 && <p className="ks-s q">{a} kunida bunday yozuv yo'q.</p>}
      {msg && <p className="ks-s" role="status">{msg}</p>}
      <div className="pg-go ks-e"><button className="btn" disabled={!total || !b}>Sanani tuzatish</button></div>
    </form>
  );
}
