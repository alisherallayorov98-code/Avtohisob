// Mijoz nazorati: doimiy mijoz odatdagidan uzoq yuk olmasa, shu yerda chiqadi. Hisob lib/monitoring.js.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { customerSummaryAll } from '../lib/customerSummary';
import { activityStatus } from '../lib/monitoring';
import CustomerCard from '../components/CustomerCard';
import Modal from '../components/Modal';
import Paginator from '../components/Paginator';

const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('ru-RU').replace(/,/g, ' ');
const dateOf = (ts) => (ts > 1e10 ? new Date(ts).toLocaleDateString('ru-RU') : '');
const PRESETS = [[10, '10 kun'], [14, '2 hafta'], [30, '1 oy'], [45, '45 kun']];
const ORDER = { alert: 0, never: 1, warning: 2, ok: 3 };
const PAGE = 100;

function DaysForm({ customer, globalDays, onSave, onClose }) {
  const [v, setV] = useState(String(customer.monitorDays || ''));
  const save = (e) => { e.preventDefault(); onSave(Math.floor(Number(v)) > 0 ? Math.floor(Number(v)) : null); onClose(); };
  return (
    <Modal title={customer.name} onClose={onClose}>
      <p>Necha kun yuk olmasa, sizga eslatay?</p>
      <form onSubmit={save}>
        <div className="ld-p"><label>Kun<input type="number" min={1} value={v} onChange={e => setV(e.target.value)} placeholder={`bo'sh qolsa ${globalDays} kun`} autoFocus /></label></div>
        <div className="pg-go"><button className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}

export default function Monitoring() {
  const data = useData();
  const navigate = useNavigate();
  const { customers, appSettings, updateAppSettings, setMonitor, currentUser } = data;
  const isAdmin = currentUser?.role === 'admin';
  const globalDays = Number(appSettings.monitorDays) || 14;
  const [filter, setFilter] = useState('');
  const [card, setCard] = useState(null);
  const [edit, setEdit] = useState(null);
  const [page, setPage] = useState(1);

  const list = useMemo(() => {
    const stat = customerSummaryAll(data);
    return customers.filter(c => c.monitored)
      .map(c => { const s = stat.get(c.id); return { c, debt: Number(s?.qolganQarz || 0), act: activityStatus(s, c, globalDays) }; })
      .sort((a, b) => ORDER[a.act.status.key] - ORDER[b.act.status.key] || (b.act.daysSince || 0) - (a.act.daysSince || 0));
  }, [customers, data, globalDays]);
  const of = (k) => list.filter(m => k === 'all' || (k === 'alert' ? ['alert', 'never'].includes(m.act.status.key) : m.act.status.key === k));
  const quiet = of('alert').length;
  const cur = filter || (quiet ? 'alert' : 'all');
  const shown = of(cur);
  useEffect(() => { setPage(1); }, [cur]);
  const at = Math.min(page, Math.max(1, Math.ceil(shown.length / PAGE)));

  if (list.length === 0) return (
    <div className="pg"><p className="rb-say">Hali kuzatiladigan mijoz yo'q.</p>
      <p className="pg-t">Mijozlar bazasida doimiy mijozni nazoratga qo'shing. U {globalDays} kun yuk olmasa, shu yerda chiqadi.</p>
      <button className="btn" onClick={() => navigate('/customers')}>Mijozlar bazasi</button></div>
  );
  return (
    <div className="pg">
      <p className="rb-say">{quiet > 0 ? <><b className="bad">{quiet} ta mijoz</b> ko'pdan beri yuk olmayapti. Qo'ng'iroq qilib ko'ring.</> : 'Hamma doimiy mijoz vaqtida yuk olyapti.'}</p>
      <div className="chips">{[['alert', 'Yuk olmayapti'], ['warning', 'Vaqti kelyapti'], ['ok', 'Yaxshi'], ['all', 'Hammasi']].map(([k, l]) => <button key={k} className={cur === k ? 'on' : ''} onClick={() => setFilter(k)}>{l} <i>{of(k).length}</i></button>)}</div>
      {isAdmin && (
        <div className="drf"><span>Necha kun yuk olmasa eslatsin</span>
          {PRESETS.map(([d, l]) => <button key={d} className={globalDays === d ? 'on' : ''} onClick={() => updateAppSettings({ monitorDays: d })}>{l}</button>)}
          <div><input type="number" min={1} aria-label="Boshqa kun soni" value={globalDays} onChange={e => updateAppSettings({ monitorDays: Math.max(1, Number(e.target.value) || 1) })} /><span>kun</span></div>
        </div>
      )}
      {shown.length === 0 ? <p className="sh-ok">Bu yerda mijoz yo'q.</p> : <>
        <table className="tb">
          <thead><tr><th>Mijoz</th><th>Yuk olmaganiga</th><th>Oxirgi yuk</th><th>Telefon</th><th className="n">Qarzi</th><th /></tr></thead>
          <tbody>{shown.slice((at - 1) * PAGE, at * PAGE).map(({ c, debt, act }) => (
            <tr key={c.id}>
              <td className="h"><button className="rb-n" onClick={() => setCard(c.name)}>{c.name}</button></td>
              <td data-l="Yuk olmaganiga" className={act.status.key === 'alert' ? 'bad' : ''}>{act.daysSince === null ? 'hali yuk olmagan' : act.daysSince === 0 ? 'bugun oldi' : `${act.daysSince} kun`}<small>{act.threshold} kunda eslatadi</small></td>
              <td className={act.lastSaleAt ? '' : 'e'} data-l="Oxirgi yuk">{dateOf(act.lastSaleAt) || '—'}</td>
              <td className={c.phone ? '' : 'e'} data-l="Telefon">{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : '—'}</td>
              <td className={`n big ${debt > 0 ? '' : 'e'}`} data-l="Qarzi">{debt > 0 ? fmt(debt) : '—'}</td>
              <td className="a"><div className="rb-b"><button className="q" onClick={() => setEdit(c)}>Kunini o'zgartirish</button><button className="q" onClick={() => { if (window.confirm(`${c.name} nazoratdan olinsinmi?\n\nMijozning o'zi o'chmaydi.`)) setMonitor(c.id, false); }}>Kuzatmaslik</button></div></td>
            </tr>
          ))}</tbody>
        </table>
        <Paginator total={shown.length} page={at} setPage={setPage} pageSize={PAGE} />
      </>}
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
      {edit && <DaysForm customer={edit} globalDays={globalDays} onSave={d => setMonitor(edit.id, true, d)} onClose={() => setEdit(null)} />}
    </div>
  );
}
