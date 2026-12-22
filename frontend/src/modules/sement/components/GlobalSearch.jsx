// Umumiy qidiruv (tepada). Mijoz topilsa kartochkasi, mashina topilsa Olingan tonnadagi qatori ochiladi.
// Mantiq lib/search.js da.
import { useMemo, useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { searchAll } from '../lib/search';
import { canOpen } from '../menu';
import CustomerCard from './CustomerCard';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');

export default function GlobalSearch() {
  const navigate = useNavigate();
  const data = useData();
  const { customers, debtRows, advanceRows, salesRows, soldRows, skladRows, tgOrders, recvRows, currentUser } = data;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState(null);
  const [at, setAt] = useState(0);

  const res = useMemo(() => (open ? searchAll({ customers, debtRows, advanceRows, salesRows, soldRows, skladRows, tgOrders, recvRows }, q) : null),
    [open, q, customers, debtRows, advanceRows, salesRows, soldRows, skladRows, tgOrders, recvRows]);
  const trucks = res && canOpen('/recv_tons', currentUser?.role || '') ? res.trucks : [];
  const close = () => { setOpen(false); setAt(0); };
  const rows = res ? [
    ...res.customers.map(c => ({ key: 'c' + c.name, run: () => { setCard(c.name); close(); }, main: c.name, sub: [c.own ? c.phone : c.why, !c.inBase && "bazada yo'q"].filter(Boolean).join(', '), side: c.debt > 0 ? `${fmt(c.debt)} so'm qarz` : '', bad: true })),
    ...trucks.map(r => ({ key: 't' + r.id, truck: true, run: () => { navigate(`/recv_tons?focus=${r.id}`); close(); setQ(''); }, main: r.vehicleNo || 'Raqamsiz mashina', sub: [r.source, r.brand].filter(Boolean).join(', '), side: `${r.tons} tonna, ${r.date}` })),
  ] : [];
  const cur = Math.min(at, rows.length - 1);
  const firstTruck = rows.findIndex(r => r.truck);

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(cur + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(cur - 1, 0)); }
    else if (e.key === 'Enter' && rows[cur]) { rows[cur].run(); e.currentTarget.blur(); }
    else if (e.key === 'Escape') close();
  };

  return (
    <div className="gs">
      <input type="search" value={q} placeholder="Mijoz, telefon, mashina yoki summa" aria-label="Qidirish" autoComplete="off"
        onChange={e => { setQ(e.target.value); setOpen(true); setAt(0); }} onFocus={() => setOpen(true)} onBlur={close} onKeyDown={onKey} />
      {res && (
        <div className="gs-l" onMouseDown={e => e.preventDefault()}>
          {!rows.length && <p>Hech narsa topilmadi. Ismning bir qismini yoki telefonning oxirgi raqamlarini yozib ko'ring.</p>}
          {rows.map((r, i) => (
            <div key={r.key}>
              {i === 0 && !r.truck && <h4>Mijozlar</h4>}
              {i === firstTruck && <>{res.more > 0 && <p>Yana {res.more} ta mijoz bor. Aniqroq yozing.</p>}<h4>Zavoddan kelgan mashinalar</h4></>}
              <button type="button" className={i === cur ? 'on' : ''} onClick={r.run}><span><b>{r.main}</b>{r.sub && <small>{r.sub}</small>}</span>{r.side && <em className={r.bad ? 'bad' : ''}>{r.side}</em>}</button>
            </div>
          ))}
          {firstTruck < 0 && res.more > 0 && <p>Yana {res.more} ta mijoz bor. Aniqroq yozing.</p>}
          {firstTruck >= 0 && res.moreTrucks > 0 && <p>Yana {res.moreTrucks} ta mashina bor. Aniqroq yozing.</p>}
        </div>
      )}
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
    </div>
  );
}
