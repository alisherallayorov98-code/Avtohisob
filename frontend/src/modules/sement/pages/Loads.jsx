// Egasiz yuklar: zavoddan kelgan, lekin na mijozga yozilgan, na omborga tushgan mashinalar.
// Hisob lib/loadControl.js da (testlangan). Yozilgan sotuv yukka bog'lanadi (recvId) — yuk ro'yxatdan o'zi chiqadi.
import { useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import CustomerSelect from '../components/CustomerSelect';
import MoneyInput from '../components/MoneyInput';
import { parseNum } from '../lib/parseNum';
import { openLoads, likelySales } from '../lib/loadControl';

const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => (Math.round(Number(n || 0) * 1000) / 1000).toLocaleString('ru-RU');
const CH = [['nasiya', 'Qarzga'], ['naqd', 'Naqd'], ['bank', 'Bank'], ['click', 'Click']];
const when = (d) => (d === 0 ? 'Bugun keldi' : d === 1 ? 'Kecha keldi' : `${d} kun oldin keldi`);
let seq = 0;
const blank = (tons = '') => ({ k: ++seq, customer: '', tons: String(tons), price: '', ch: 'nasiya' });

function Load({ x, isAdmin }) {
  const d = useData();
  const { row, left, days } = x;
  const [parts, setParts] = useState(null);
  const [err, setErr] = useState('');
  const likely = useMemo(() => likelySales(x, d.salesRows), [x, d.salesRows]);
  const lastPrice = useMemo(() => [...d.salesRows].reverse().find(s => Number(s.pricePerTon) > 0 && (!row.cementType || !s.cementType || s.cementType === row.cementType))?.pricePerTon, [d.salesRows, row.cementType]);

  const set = (k, f) => { setErr(''); setParts(p => p.map(s => (s.k === k ? { ...s, ...f } : s))); };
  const sum = (parts || []).reduce((s, p) => s + parseNum(p.tons), 0);
  const rest = Math.round((left - sum) * 1000) / 1000;
  const wh = row.warehouseId || d.defaultWhId;

  const save = () => {
    for (const p of parts) {
      if (!p.customer.trim()) return setErr('Mijozni tanlang.');
      if (!(parseNum(p.tons) > 0)) return setErr('Necha tonna ekanini yozing.');
      if (!(parseNum(p.price) > 0)) return setErr('1 tonna narxini yozing.');
    }
    if (rest < -0.001) return setErr(`Bu yukda ${fmtT(left)} tonna qolgan, siz ${fmtT(sum)} tonna yozdingiz.`);
    for (const p of parts) {
      if (!d.addSaleRow({
        customer: p.customer, tons: parseNum(p.tons), pricePerTon: parseNum(p.price), paymentChannel: p.ch, warehouseId: wh,
        vehicleNo: row.vehicleNo || '', date: row.factoryTime || row.date, factoryTime: row.factoryTime || '',
        note: `Zavod: ${row.source}`, recvId: row.id, cementType: row.cementType || '', contractNo: row.contractNo || '',
      })) return setErr("Saqlanmadi, qaytadan urinib ko'ring.");
    }
    setParts(null);
  };
  const toStock = () => d.updateRecvRow(row.id, { toStock: { at: Date.now(), by: d.currentUser?.name || '', tons: left } });

  return (
    <article className={`rb-f ${days >= 1 ? 'xato' : ''}`}>
      <div className="ld-h">
        <div>
          <h3>{row.vehicleNo || 'Mashina raqami yozilmagan'}</h3>
          <p>{row.source}{row.cementType ? `, ${row.cementType}` : ''}. {when(days)} ({row.date}){row.worker ? `, ${row.worker} yozgan` : ''}</p>
        </div>
        <div className="ld-n"><b>{fmtT(left)} tonna</b>{isAdmin && Number(row.pricePerTon) > 0 && <span>{fmt(left * row.pricePerTon)} so'mlik</span>}{left < Number(row.tons) - 0.05 && <span>{fmtT(row.tons)} tonnadan qolgani</span>}</div>
      </div>

      {!parts && likely.map(s => (
        <div className="ld-l" key={s.id}>
          <span>{s.date} kuni <b>{s.customer}</b>ga {fmtT(s.tons)} tonna yozilgan. Shu yukmi?</span>
          <button className="btn q" onClick={() => d.updateSaleRow(s.id, { recvId: row.id, vehicleNo: s.vehicleNo || row.vehicleNo || '', contractNo: s.contractNo || row.contractNo || '' })}>Ha, shu</button>
        </div>
      ))}

      {!parts ? (
        <div className="ld-a">
          <button className="btn" onClick={() => setParts([blank(left)])}>Mijozga yozish</button>
          <button className="btn q" onClick={toStock}>Omborga tushdi</button>
        </div>
      ) : (
        <div className="ld-f">
          {parts.map(p => (
            <div className="ld-p" key={p.k}>
              <label className="c">Mijoz<CustomerSelect value={p.customer} onChange={v => set(p.k, { customer: v })} placeholder="Ismini yozing" width="100%" /></label>
              <label>Tonna<input inputMode="decimal" value={p.tons} onChange={e => set(p.k, { tons: e.target.value })} /></label>
              <label>1 tonna narxi<MoneyInput value={p.price} onChange={e => set(p.k, { price: e.target.value })} placeholder={lastPrice ? `oxirgisi ${fmt(lastPrice)}` : 'narx'} /></label>
              <label>To'lov<select value={p.ch} onChange={e => set(p.k, { ch: e.target.value })}>{CH.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              {parts.length > 1 && <button className="rb-n" onClick={() => setParts(parts.filter(s => s.k !== p.k))}>Olib tashlash</button>}
            </div>
          ))}
          <p className={rest < -0.001 ? 'bad' : ''}>
            Jami {fmt(parts.reduce((s, p) => s + parseNum(p.tons) * parseNum(p.price), 0))} so'm. {rest > 0.001 ? `Yana ${fmtT(rest)} tonna egasiz qoladi.` : rest < -0.001 ? `${fmtT(-rest)} tonna ortiq yozildi.` : "Yuk to'liq yozildi."}
          </p>
          {err && <p className="bad" role="alert">{err}</p>}
          <div className="ld-a">
            <button className="btn" onClick={save}>Saqlash</button>
            <button className="btn q" onClick={() => setParts([...parts, blank(rest > 0 ? rest : '')])}>Yana mijoz qo'shish</button>
            <button className="btn q" onClick={() => { setParts(null); setErr(''); }}>Bekor qilish</button>
          </div>
        </div>
      )}
    </article>
  );
}

export default function Loads() {
  const data = useData();
  const isAdmin = data.currentUser?.role === 'admin';
  const [n, setN] = useState(30);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => openLoads(data), [data.recvRows, data.salesRows, data.soldRows, data.skladRows, data.cementOpening]);
  const late = list.filter(x => x.days >= 1), today = list.filter(x => x.days === 0);
  const tons = (l) => l.reduce((s, x) => s + x.left, 0);
  const cost = list.reduce((s, x) => s + x.left * Number(x.row.pricePerTon || 0), 0);
  const recent = data.recvRows.filter(r => r.toStock?.at).sort((a, b) => b.toStock.at - a.toStock.at).slice(0, 10);

  return (
    <div className="rb">
      <p className="rb-say">
        {list.length === 0 ? "Hamma yuk joyida: har biri mijozga yozilgan yoki omborga tushgan."
          : <><b>{list.length} ta yuk</b> hech kimga yozilmagan, jami <b>{fmtT(tons(list))} tonna</b>{isAdmin && cost > 0 && <> ({fmt(cost)} so'mlik)</>}.{late.length > 0 && <> <b className="bad">{late.length} tasi kechikdi.</b></>}</>}
      </p>
      {late.length > 0 && <section><h2>Kechikkan<small>Bir kundan oshdi. Yuk kimga ketganini aniqlang</small></h2>{late.slice(0, n).map(x => <Load key={x.row.id} x={x} isAdmin={isAdmin} />)}
        {late.length > n && <button className="rb-more" onClick={() => setN(n + 30)}>Yana {late.length - n} ta</button>}</section>}
      {today.length > 0 && <section><h2>Bugungi<small>Kun oxirigacha yozib qo'ying</small></h2>{today.map(x => <Load key={x.row.id} x={x} isAdmin={isAdmin} />)}</section>}
      {recent.length > 0 && (
        <section>
          <h2>Omborga tushgan yuklar<small>Oxirgi {recent.length} tasi. Xato bo'lsa, qaytaring</small></h2>
          {recent.map(r => (
            <div className="rb-i" key={r.id}>
              <div className="rb-t"><b>{r.vehicleNo || 'Raqamsiz'}</b><small>{r.date}, {fmtT(r.toStock.tons || r.tons)} tonna{r.toStock.by ? `, ${r.toStock.by} belgilagan` : ''}</small></div>
              <div className="rb-b"><button className="q" onClick={() => data.updateRecvRow(r.id, { toStock: null })}>Qaytarish</button></div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
