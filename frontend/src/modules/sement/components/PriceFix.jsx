// Zavod narxi o'zgardi: yuklar narxini va shu yuklardan qilingan qarzga sotuvlarni birdaniga to'g'rilash (faqat rahbar).
// preset — [{ row, price }] (zavod faylidan kelgan tuzatish); bo'lmasa zavod va kun shu yerda tanlanadi.
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useData } from '../context/DataContext';
import MoneyInput from './MoneyInput';
import { parseNum } from '../lib/parseNum';
import { uniqueNames, sameName } from '../lib/customerRef';
import { todayISO, shiftISO, inRange } from '../lib/dateRange';
import { priceEffect } from '../lib/loadControl';

const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('ru-RU');

export default function PriceFix({ preset = null, onClose }) {
  const { recvRows, salesRows, updateRecvRow, fixSalePrice } = useData();
  const names = useMemo(() => uniqueNames(recvRows.map(r => r.source)).filter(Boolean), [recvRows]);
  const [src, setSrc] = useState(names[0] || '');
  const [from, setFrom] = useState(shiftISO(todayISO(), -1));
  const [to, setTo] = useState(todayISO());
  const [old, setOld] = useState(null);
  const [price, setPrice] = useState('');
  const [add, setAdd] = useState(null);       // null — zavod farqi bilan bir xil
  const [withSales, setWithSales] = useState(true);
  const [off, setOff] = useState(() => new Set());
  const [done, setDone] = useState(null);

  const found = preset ? [] : recvRows.filter(r => sameName(r.source, src) && inRange(r.date, { from, to }));
  const prices = [...found.reduce((m, r) => m.set(Number(r.pricePerTon || 0), (m.get(Number(r.pricePerTon || 0)) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  const oldP = old !== null && prices.some(([p]) => p === old) ? old : prices[0]?.[0];
  const newP = parseNum(price);
  const loads = preset || found.filter(r => Number(r.pricePerTon || 0) === oldP).map(row => ({ row, price: newP }));
  const picked = loads.filter(c => !off.has(c.row.id));
  const ready = picked.length > 0 && (preset || (newP > 0 && newP !== oldP));
  const eff = ready ? priceEffect(picked, salesRows, add === null ? null : parseNum(add)) : [];
  const debt = eff.filter(e => e.how === 'qarz' && e.from !== e.to), cash = eff.length - eff.filter(e => e.how === 'qarz').length;
  const factoryDiff = picked.reduce((s, c) => s + (Number(c.price) - Number(c.row.pricePerTon || 0)) * Number(c.row.tons || 0), 0);
  const salesDiff = debt.reduce((s, e) => s + (e.to - e.from) * Number(e.sale.tons || 0), 0);
  const toggle = (id) => setOff(p => { const s = new Set(p); if (s.has(id)) s.delete(id); else s.add(id); return s; });

  const apply = () => {
    let loadsN = 0, salesN = 0; const failed = [];
    picked.forEach(c => { if (updateRecvRow(c.row.id, { pricePerTon: Number(c.price) })) loadsN += 1; });
    if (withSales) debt.forEach(e => { if (fixSalePrice(e.sale.id, e.to)) salesN += 1; else failed.push(e.sale); });
    setDone({ loadsN, salesN, failed });
  };

  return createPortal(
    <div className="sement-root sm-modal" onClick={onClose}>
      <div className="pf" onClick={e => e.stopPropagation()} role="dialog" aria-label="Zavod narxi o'zgardi">
        <header><b>Zavod narxi o'zgardi</b><button onClick={onClose} aria-label="Yopish">✕</button></header>
        {done ? (
          <>
            <p className="pf-ok">{done.loadsN} ta yuk va {done.salesN} ta sotuv narxi to'g'rilandi.</p>
            {done.failed.length > 0 && <><p>Bu mijozlar yangi narxdan ko'p to'lab qo'ygan. Ularni qo'lda ko'rib chiqing:</p>
              <ul>{done.failed.map(s => <li key={s.id}>{s.customer}, {s.date}, {fmtT(s.tons)} tonna</li>)}</ul></>}
            <button className="btn" onClick={onClose}>Tayyor</button>
          </>
        ) : (
          <>
            {!preset && (
              <div className="ld-p">
                <label className="c">Zavod<select value={src} onChange={e => { setSrc(e.target.value); setOld(null); }}>{names.map(n => <option key={n}>{n}</option>)}</select></label>
                <label>Qaysi kundan<input type="date" value={from} max={todayISO()} onChange={e => setFrom(e.target.value || from)} /></label>
                <label>Qaysi kungacha<input type="date" value={to} max={todayISO()} onChange={e => setTo(e.target.value || to)} /></label>
              </div>
            )}
            {!preset && (prices.length === 0 ? <p>Bu kunlarda shu zavoddan yuk kelmagan.</p> : (
              <>
                <p>Xato yozilgan narx qaysi?</p>
                <div className="rb-chips">{prices.map(([p, n]) => <button key={p} className={p === oldP ? 'on' : ''} onClick={() => { setOld(p); setOff(new Set()); }}>{p ? fmt(p) : 'Narxsiz'} ({n} ta yuk)</button>)}</div>
                <div className="ld-p"><label>To'g'ri narx, 1 tonna<MoneyInput value={price} onChange={e => setPrice(e.target.value)} placeholder="masalan 640 000" /></label></div>
              </>
            ))}
            {loads.length > 0 && (preset || newP > 0) && (
              <div className="pf-l">
                {loads.map(c => (
                  <label key={c.row.id}><input type="checkbox" checked={!off.has(c.row.id)} onChange={() => toggle(c.row.id)} />
                    <span>{c.row.vehicleNo || 'Raqamsiz'}, {c.row.date}, {fmtT(c.row.tons)} tonna</span><b>{fmt(c.row.pricePerTon)} → {fmt(c.price)}</b></label>
                ))}
              </div>
            )}
            {ready && eff.length > 0 && (
              <div className="pf-s">
                <label className="pf-c"><input type="checkbox" checked={withSales} onChange={e => setWithSales(e.target.checked)} /><b>Shu yuklardan sotilganini ham to'g'rilash</b></label>
                {withSales && (
                  <>
                    <div className="ld-p"><label>Sotuv narxiga qo'shiladi (1 tonnaga)
                      <input inputMode="numeric" value={add === null ? '' : add} onChange={e => setAdd(e.target.value === '' ? null : e.target.value)} placeholder="zavod farqi bilan bir xil" /></label></div>
                    <div className="pf-l">{debt.map(e => <div key={e.sale.id}><span>{e.sale.customer}, {fmtT(e.sale.tons)} tonna</span><b>{fmt(e.from)} → {fmt(e.to)}</b></div>)}</div>
                    {cash > 0 && <p>{cash} ta sotuvning puli olib bo'lingan, ularning narxi o'zgarmaydi.</p>}
                  </>
                )}
              </div>
            )}
            {ready && (
              <>
                <p className="pf-t">Zavodga qarzimiz {factoryDiff >= 0 ? "ko'payadi" : 'kamayadi'}: <b>{fmt(Math.abs(factoryDiff))} so'm</b>.
                  {withSales && salesDiff !== 0 && <> Mijozlar qarzi {salesDiff > 0 ? "ko'payadi" : 'kamayadi'}: <b>{fmt(Math.abs(salesDiff))} so'm</b>.</>}</p>
                <button className="btn" onClick={apply}>To'g'rilash</button>
              </>
            )}
          </>
        )}
      </div>
    </div>, document.body);
}
