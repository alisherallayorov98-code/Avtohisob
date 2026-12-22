import { useState, useEffect, useCallback } from 'react';
import { useData } from '../context/DataContext';
import { parseNum } from '../lib/parseNum';
import { driverBalance, driverCashRows } from '../lib/driverBalance';
import { sortByDateDesc } from '../lib/dateRange';
import { sameName } from '../lib/customerRef';
import { api } from '../api';
import { BOT_ENABLED } from '../lib/features';
import MoneyInput from '../components/MoneyInput';
import ExcelExport from '../components/ExcelExport';
import Modal from '../components/Modal';
import Paginator from '../components/Paginator';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const CH = [['naqd', 'Naqd'], ['bank', 'Bank'], ['click', 'Click']];
const chName = (v) => (CH.find(([k]) => k === v) || [])[1] || '';
const BOT_USER = 'sementchiuzbot'; // deep link uchun
const PAGE_SIZE = 100;
const EMPTY = { name: '', carNumber: '', phone: '', tariffId: '' };
const TRIP = { destination: '', price: '', note: '', isPayment: false, channel: 'naqd' };

function DriverForm({ title, start, tariffs, onSave, onClose }) {
  const [f, setF] = useState(start);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (f.name.trim() && onSave({ ...f, name: f.name.trim(), tariffId: f.tariffId ? Number(f.tariffId) : null }) !== false) onClose(); }}>
        <div className="ld-p">
          <label className="c">Ismi<input value={f.name} onChange={set('name')} required autoFocus /></label>
          <label>Mashina raqami<input value={f.carNumber} onChange={set('carNumber')} placeholder="01 A 123 AA" /></label>
          <label>Telefoni<input value={f.phone} onChange={set('phone')} placeholder="+998..." /></label>
          {tariffs.length > 0 && <label>Tarif<select value={f.tariffId || ''} onChange={set('tariffId')}><option value="">Tanlanmagan</option>{tariffs.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
        </div>
        <div className="pg-go"><button className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}

export default function Drivers() {
  const data = useData();
  const { drivers, addDriver, updateDriver, deleteDriver, driverTrips, addDriverTrip, deleteDriverTrip,
    driverTariffs, totalCashBalance, totalBankBalance, totalClickBalance } = data;
  const tariffs = driverTariffs || [];

  const [form, setForm]     = useState(null); // 'new' yoki haydovchi
  const [openId, setOpenId] = useState(null);
  const [trip, setTrip]     = useState(TRIP);
  const [search, setSearch] = useState('');
  const [only, setOnly]     = useState('all');
  const [page, setPage]     = useState(1);
  const [menuId, setMenuId] = useState(null);

  // Botdan kelgan, tasdiq kutayotgan qatnovlar
  const [pending, setPending]     = useState([]);
  const [photoUrls, setPhotoUrls] = useState({}); // tripId → url
  const [busy, setBusy]           = useState({});
  const [photo, setPhoto]         = useState(null);

  const fetchPending = useCallback(async () => {
    if (!BOT_ENABLED) return;   // kutilayotgan reyslar faqat haydovchi botidan keladi
    try {
      const res = await api.getPendingDriverTrips();
      if (res.ok) setPending(res.trips || []);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    fetchPending();
    const id = setInterval(fetchPending, 15000);
    return () => clearInterval(id);
  }, [fetchPending]);
  useEffect(() => {
    pending.forEach(async (t) => {
      if (!t.photoFileId || photoUrls[t.id]) return;
      try {
        const res = await api.getDriverPhotoUrl(t.photoFileId);
        if (res.ok && res.url) setPhotoUrls(p => ({ ...p, [t.id]: res.url }));
      } catch { /* ignore */ }
    });
  }, [pending]);
  const decide = async (id, call) => {
    setBusy(p => ({ ...p, [id]: true }));
    try { await call(); setPending(p => p.filter(t => t.id !== id)); } catch (e) { alert('Xato: ' + e.message); }
    setBusy(p => ({ ...p, [id]: false }));
  };
  const reject = (id) => {
    const reason = window.prompt('Nega rad etasiz? (yozmasangiz ham bo\'ladi)');
    if (reason !== null) decide(id, () => api.rejectDriverTrip(id, reason));
  };

  // Hisob lib/driverBalance.js da — hamma sahifada bitta manba
  const all = drivers.map(d => ({ ...d, ...driverBalance(d, data) }));
  const q = search.trim().toLowerCase();
  const base = all.filter(d => !q || d.name.toLowerCase().includes(q) || (d.carNumber || '').toLowerCase().includes(q) || (d.phone || '').includes(q));
  const list = base.filter(d => only === 'all' || (only === 'owe' ? d.balance > 0 : d.balance < 0));
  const owe = all.filter(d => d.balance > 0), debt = owe.reduce((s, d) => s + d.balance, 0);
  useEffect(() => { setPage(1); }, [search, only]);

  const cur = openId != null && all.find(d => d.id === openId);
  const show = (id, isPayment = false) => { setTrip({ ...TRIP, isPayment }); setOpenId(id); };
  const have = { naqd: totalCashBalance, bank: totalBankBalance, click: totalClickBalance }[trip.channel] || 0;
  const places = [...new Set(driverTrips.filter(t => !t.isPayment && t.destination).map(t => t.destination))];
  const history = cur ? sortByDateDesc([
    ...driverTrips.filter(t => t.driverId === cur.id),
    // Kassirda "Pul berdim" orqali berilgani ham shu yerda ko'rinsin: jamiga kiradi
    ...driverCashRows(cur, data).map(r => ({ id: `k${r.id}`, createdAt: r.createdAt, date: r.date, isPayment: true, kassir: true, channel: r.channel, price: Math.abs(Number(r.amount)), note: typeof r.desc === 'object' ? r.desc.latn : r.desc })),
  ]) : [];

  const saveDriver = (f) => {
    const old = form !== 'new' && form;
    if (drivers.some(d => d.id !== old?.id && sameName(d.name, f.name)) &&
      !window.confirm(`${f.name} degan haydovchi bor. Ismi bir xil bo'lsa, hisoblari aralashib ketishi mumkin.\n\nBaribir saqlansinmi?`)) return false;
    if (old) updateDriver(old.id, f); else addDriver(f.name, f.carNumber, f.phone, f.tariffId);
    return true;
  };
  const remove = (d) => {
    setMenuId(null);
    if (window.confirm(`${d.name} o'chirilsinmi?\n\nQatnovlari ham o'chadi.${d.tripPaid > 0 ? ` Unga berilgan ${fmt(d.tripPaid)} so'm kassaga qaytgan bo'lib qoladi.` : ''}`)) deleteDriver(d.id);
  };
  const saveTrip = (e) => {
    e.preventDefault();
    const amt = parseNum(trip.price);
    if (!(amt > 0)) { alert("Summa 0 dan katta bo'lishi kerak."); return; }
    // Pul berish — kassadan haqiqiy chiqim, shuning uchun qoldiq tekshiriladi
    if (trip.isPayment && amt > Number(have) + 0.001 &&
      !window.confirm(`${chName(trip.channel)}da ${fmt(have)} so'm bor, siz ${fmt(amt)} so'm beryapsiz.\n\nHisob minusga tushadi. Davom etilsinmi?`)) return;
    if (!addDriverTrip(cur.id, trip.isPayment ? 'Avans' : trip.destination.trim(), amt, trip.isPayment, trip.note, trip.channel)) return;
    setTrip({ ...TRIP, isPayment: trip.isPayment, channel: trip.channel });
  };
  const removeTrip = (t) => {
    if (window.confirm(t.isPayment ? `${fmt(t.price)} so'm to'lov o'chirilsinmi?\n\nPul kassaga qaytadi.` : `${t.destination} qatnovi o'chirilsinmi?`)) deleteDriverTrip(t.id);
  };
  const Balance = ({ v }) => v > 0 ? fmt(v) : v < 0 ? <span className="ok">{fmt(-v)} oldindan olgan</span> : <span className="ok">Qarz yo'q</span>;
  const myPending = cur ? pending.filter(t => t.driverId === cur.id) : [];

  return (
    <div className="pg">
      <p className="rb-say">{debt > 0 ? <>{owe.length} ta haydovchiga <b>{fmt(debt)} so'm</b> berishimiz kerak.</> : "Haydovchilardan qarzimiz yo'q."}</p>

      <div className="pg-bar">
        <button className="btn" onClick={() => setForm('new')}>Yangi haydovchi</button>
        <input type="search" placeholder="Ismi yoki mashina raqami" value={search} onChange={e => setSearch(e.target.value)} />
        <ExcelExport filename="Haydovchilar" sheetName="Haydovchilar" title="Haydovchilar hisoboti"
          columns={[
            { header: 'Ism', value: d => d.name },
            { header: 'Mashina raqami', value: d => d.carNumber || '' },
            { header: 'Telefon', value: d => d.phone || '' },
            { header: 'Qatnovlar (ta)', value: d => d.tripsCount },
            { header: "Ishlagani (so'm)", value: d => d.earnings },
            { header: "Berilgani (so'm)", value: d => d.totalPaid },
            { header: "Qolgani (so'm)", value: d => d.balance },
          ]} rows={list} />
      </div>
      <div className="chips">
        {[['all', 'Hammasi', base.length], ['owe', 'Pul berish kerak', base.filter(d => d.balance > 0).length], ['pre', 'Oldindan olgan', base.filter(d => d.balance < 0).length]]
          .filter(([k, , n]) => k !== 'pre' || n > 0 || only === k).map(([k, l, n]) => <button key={k} className={only === k ? 'on' : ''} onClick={() => setOnly(k)}>{l} <i>{n}</i></button>)}
      </div>

      {list.length === 0 ? <p className="sh-ok">{drivers.length === 0 ? 'Hali haydovchi yozilmagan.' : 'Bunday haydovchi topilmadi.'}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Haydovchi</th><th>Telefoni</th><th className="n">Qatnovi</th><th className="n">Ishlagani</th><th className="n">Berganimiz</th><th className="n">Berishimiz kerak</th><th /></tr></thead>
            <tbody>
              {list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(d => {
                const wait = pending.filter(t => t.driverId === d.id).length;
                return (
                  <tr key={d.id}>
                    <td className="h"><button className="rb-n" onClick={() => show(d.id)}>{d.name}</button><small>{[d.carNumber, tariffs.find(t => t.id === d.tariffId)?.name].filter(Boolean).join(', ')}</small>{wait > 0 && <small className="bad">{wait} ta qatnovi tasdiq kutyapti</small>}</td>
                    <td className={d.phone ? '' : 'e'} data-l="Telefoni">{d.phone ? <a href={`tel:${d.phone}`}>{d.phone}</a> : '—'}</td>
                    <td className="n" data-l="Qatnovi">{d.tripsCount}</td>
                    <td className="n" data-l="Ishlagani">{fmt(d.earnings)}</td>
                    <td className="n" data-l="Berganimiz">{fmt(d.totalPaid)}</td>
                    <td className="n big" data-l="Berishimiz kerak"><Balance v={d.balance} /></td>
                    <td className="a"><div className="rb-b">
                      <button onClick={() => show(d.id)}>Qatnov yozish</button>
                      <button onClick={() => show(d.id, true)}>Pul berish</button>
                      <div className="pg-m">
                        <button className="q" aria-expanded={menuId === d.id} onClick={() => setMenuId(menuId === d.id ? null : d.id)}>Yana</button>
                        {menuId === d.id && <><i onClick={() => setMenuId(null)} /><div>
                          <button onClick={() => { setMenuId(null); setForm(d); }}>Ma'lumotini o'zgartirish</button>
                          <button className="bad" onClick={() => remove(d)}>O'chirish</button>
                        </div></>}
                      </div>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Paginator total={list.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}

      {form && <DriverForm title={form === 'new' ? 'Yangi haydovchi' : form.name} tariffs={tariffs} onSave={saveDriver} onClose={() => setForm(null)}
        start={form === 'new' ? EMPTY : { name: form.name, carNumber: form.carNumber || '', phone: form.phone || '', tariffId: form.tariffId || '' }} />}

      {cur && (
        <Modal title={cur.name} wide onClose={() => setOpenId(null)}>
          <p>{[cur.carNumber, cur.phone].filter(Boolean).join(', ')}</p>
          <div className="sh-has ks-b">
            <div><span>{cur.tripsCount} ta qatnovda ishlagani</span><b>{fmt(cur.earnings)}</b></div>
            <div><span>Berganimiz</span><b>{fmt(cur.totalPaid)}</b></div>
            <div><span>{cur.balance < 0 ? 'Oldindan olgani' : 'Berishimiz kerak'}</span><b className={cur.balance > 0 ? 'bad' : ''}>{fmt(Math.abs(cur.balance))}</b></div>
          </div>

          {BOT_ENABLED && !cur.telegramChatId && (
            <p>Haydovchi botga ulanishi uchun shu havolani yuboring: {`https://t.me/${BOT_USER}?start=driver_${cur.id}`} <button className="rb-n" onClick={() => navigator.clipboard.writeText(`https://t.me/${BOT_USER}?start=driver_${cur.id}`)}>Nusxa olish</button></p>
          )}
          {myPending.map(t => (
            <div className="im" key={t.id}>
              <b>{t.destination}</b>, {t.date}, {fmt(t.price)} so'm. Haydovchi yuborgan, tasdiq kutyapti.
              {photoUrls[t.id] && <> <button className="rb-n" onClick={() => setPhoto(photoUrls[t.id])}>Rasmini ko'rish</button></>}
              <div className="pg-go"><button className="btn" disabled={busy[t.id]} onClick={() => decide(t.id, () => api.approveDriverTrip(t.id))}>Tasdiqlash</button><button className="btn q" disabled={busy[t.id]} onClick={() => reject(t.id)}>Rad etish</button></div>
            </div>
          ))}

          <form className="pg-f" onSubmit={saveTrip}>
            <div className="chips">
              <button type="button" className={trip.isPayment ? '' : 'on'} onClick={() => setTrip({ ...trip, isPayment: false })}>Qatnov yozish</button>
              <button type="button" className={trip.isPayment ? 'on' : ''} onClick={() => setTrip({ ...trip, isPayment: true })}>Pul berish</button>
            </div>
            <div className="ld-p">
              {!trip.isPayment && <label className="c">Qayerga bordi<input list="dr-joy" value={trip.destination} onChange={e => setTrip({ ...trip, destination: e.target.value })} required /></label>}
              <datalist id="dr-joy">{places.map(x => <option key={x} value={x} />)}</datalist>
              <label>{trip.isPayment ? 'Qancha berdingiz' : "Yo'l haqi"}<MoneyInput value={trip.price} onChange={e => setTrip({ ...trip, price: e.target.value })} required /></label>
              <label>Izoh<input value={trip.note} onChange={e => setTrip({ ...trip, note: e.target.value })} placeholder="yozmasa ham bo'ladi" /></label>
            </div>
            {trip.isPayment && <div className="chips">{CH.map(([k, l]) => <button key={k} type="button" className={trip.channel === k ? 'on' : ''} onClick={() => setTrip({ ...trip, channel: k })}>{l}</button>)}</div>}
            <div className="pg-go"><button className="btn">{trip.isPayment ? 'Pulni berdim' : 'Qatnovni saqlash'}</button>{trip.isPayment && <span>{chName(trip.channel)}da {fmt(have)} so'm bor</span>}
              {trip.isPayment && cur.balance > 0 && <button type="button" className="rb-n" onClick={() => setTrip({ ...trip, price: String(cur.balance) })}>Hammasini berish</button>}</div>
          </form>

          {history.length === 0 ? <p>Hali qatnov ham, to'lov ham yozilmagan.</p> : (
            <table className="tb">
              <thead><tr><th>Nima</th><th>Sana</th><th className="n">Ishladi</th><th className="n">Berdik</th><th>Izoh</th><th /></tr></thead>
              <tbody>{history.map(t => (
                <tr key={t.id}>
                  <td className="h">{t.isPayment ? 'Pul berildi' : t.destination || 'Qatnov'}<small>{[t.isPayment && chName(t.channel), t.kassir && 'Kassirda yozilgan', t.fromBot && 'botdan'].filter(Boolean).join(', ')}</small></td>
                  <td data-l="Sana">{t.date}</td>
                  <td className={`n big ${t.isPayment ? 'e' : ''}`} data-l="Ishladi">{t.isPayment ? '' : fmt(t.price)}</td>
                  <td className={`n big ${t.isPayment ? '' : 'e'}`} data-l="Berdik">{t.isPayment ? fmt(t.price) : ''}</td>
                  <td className={t.note ? '' : 'e'} data-l="Izoh"><div className="rt-w">{t.note || '—'}</div></td>
                  <td className="a"><div className="rb-b">
                    {photoUrls[t.id] && <button onClick={() => setPhoto(photoUrls[t.id])}>Rasmi</button>}
                    {!t.kassir && <button className="q" onClick={() => removeTrip(t)}>O'chirish</button>}
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Modal>
      )}
      {photo && <Modal title="Rasm" wide onClose={() => setPhoto(null)}><img className="dr-img" src={photo} alt="Yuk xati" /></Modal>}
    </div>
  );
}
