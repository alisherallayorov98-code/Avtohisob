import { useState, useEffect } from 'react';
import { useData } from '../context/DataContext';
import { parseNum } from '../lib/parseNum';
import MoneyInput from '../components/MoneyInput';
import ExcelExport from '../components/ExcelExport';
import Modal from '../components/Modal';
import Paginator from '../components/Paginator';
import Drivers from './Drivers';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const CH = [['naqd', 'Naqd'], ['bank', 'Bank'], ['click', 'Click']];
const chName = (v) => (CH.find(([k]) => k === v) || [])[1] || '—';
const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
const PAGE_SIZE = 100;
const monthOf = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;

// Haydovchilar qismi — Haydovchilar sahifasining o'zi (ilgari alohida nusxa edi va
// pul berishda kassa qoldig'ini tekshirmasdi).
export default function WorkerSalary() {
  const [tab, setTab] = useState('workers');
  return (
    <>
      <div className="pg"><div className="chips">
        <button className={tab === 'workers' ? 'on' : ''} onClick={() => setTab('workers')}>Ishchilar</button>
        <button className={tab === 'drivers' ? 'on' : ''} onClick={() => setTab('drivers')}>Haydovchilar</button>
      </div></div>
      {tab === 'workers' ? <Workers /> : <Drivers />}
    </>
  );
}

function WorkerForm({ start, title, onSave, onClose }) {
  const [f, setF] = useState(start);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = (e) => {
    e.preventDefault();
    const salary = parseNum(f.salary);
    if (!f.name.trim()) return;
    if (!(salary > 0)) { alert("Oylik summasi 0 dan katta bo'lishi kerak."); return; }
    if (onSave({ ...f, name: f.name.trim(), salary }) !== false) onClose();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={save}>
        <div className="ld-p">
          <label className="c">Ismi<input value={f.name} onChange={set('name')} required autoFocus /></label>
          <label>Oyligi<MoneyInput value={f.salary} onChange={set('salary')} placeholder="masalan 4 000 000" required /></label>
          <label>Nima ish qiladi<input value={f.position} onChange={set('position')} /></label>
          <label>Telefoni<input value={f.phone} onChange={set('phone')} placeholder="+998..." /></label>
          <label>Izoh<input value={f.note} onChange={set('note')} /></label>
        </div>
        <div className="pg-go"><button className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}

function PayForm({ worker, left, balances, onPay, onClose }) {
  const [f, setF] = useState({ amount: '', note: '', channel: 'naqd' });
  const have = balances[f.channel] || 0;
  const save = (e) => {
    e.preventDefault();
    const amt = parseNum(f.amount);
    if (!(amt > 0)) { alert("Summa 0 dan katta bo'lishi kerak."); return; }
    if (amt > left + 0.001 && !window.confirm(`${worker.name}ning shu oyda ${fmt(left)} so'm oyligi qolgan, siz ${fmt(amt)} so'm beryapsiz.\n\nDavom etilsinmi?`)) return;
    // Kassa qoldig'i — Kassir va zavodga to'lov bilan bir xil qoida
    if (amt > Number(have) + 0.001 && !window.confirm(`${chName(f.channel)}da ${fmt(have)} so'm bor, siz ${fmt(amt)} so'm beryapsiz.\n\nHisob minusga tushadi. Davom etilsinmi?`)) return;
    if (onPay(worker.id, amt, f.note, f.channel)) onClose();
  };
  return (
    <Modal title={`${worker.name}ga oylik berish`} onClose={onClose}>
      <form onSubmit={save}>
        <p>Oyligi {fmt(worker.salary)}, shu oyda {fmt(left)} so'm qoldi. <button type="button" className="rb-n" onClick={() => setF({ ...f, amount: String(left) })}>Hammasini berish</button></p>
        <div className="ld-p">
          <label>Qancha berdingiz<MoneyInput value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} required autoFocus /></label>
          <label>Izoh<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="yozmasa ham bo'ladi" /></label>
        </div>
        <div className="chips">{CH.map(([k, l]) => <button key={k} type="button" className={f.channel === k ? 'on' : ''} onClick={() => setF({ ...f, channel: k })}>{l}</button>)}</div>
        <div className="pg-go"><button className="btn">Pulni berdim</button><span>{chName(f.channel)}da {fmt(have)} so'm bor</span></div>
      </form>
    </Modal>
  );
}

function Workers() {
  const { workers, addWorker, updateWorker, payWorker, deleteWorker, salaryPayments, deleteSalaryPayment,
    totalCashBalance, totalBankBalance, totalClickBalance } = useData();
  const thisMonth = monthOf(new Date());
  const [month, setMonth]   = useState(thisMonth);
  const [form, setForm]     = useState(null); // 'new' yoki xodim
  const [payId, setPayId]   = useState(null);
  const [openId, setOpenId] = useState(null);
  const [menuId, setMenuId] = useState(null);
  const [search, setSearch] = useState('');
  const [only, setOnly]     = useState('all');
  const [page, setPage]     = useState(1);

  const [mm, yyyy] = month.split('.').map(Number);
  const label = `${MONTHS[mm - 1]} ${yyyy}`;
  const move = (dir) => setMonth(monthOf(new Date(yyyy, mm - 1 + dir, 1)));
  const isNow = month === thisMonth;

  const all = workers.map(w => {
    const salary = Number(w.salary || 0);
    const paid = salaryPayments.filter(p => p.workerId === w.id && (p.date || '').endsWith(month)).reduce((s, p) => s + Number(p.amount || 0), 0);
    return { ...w, salary, monthPaid: paid, left: Math.max(0, salary - paid) };
  });
  const sum = (k, l = all) => l.reduce((s, w) => s + w[k], 0);
  const q = search.trim().toLowerCase();
  const base = all.filter(w => !q || w.name.toLowerCase().includes(q) || (w.position || '').toLowerCase().includes(q) || (w.phone || '').includes(q));
  const has = { all: () => true, left: w => w.left > 0, full: w => w.salary > 0 && w.left <= 0, none: w => !(w.salary > 0) };
  const list = base.filter(has[only]);
  const chips = [['all', 'Hammasi'], ['left', 'Oylik qolgan'], ['full', "To'liq olgan"], ['none', 'Oyligi yozilmagan']].map(([k, l]) => [k, l, base.filter(has[k]).length]).filter(([k, , n]) => k !== 'none' || n > 0 || only === k);
  useEffect(() => { setPage(1); }, [search, only, month]);
  const cur = openId != null && all.find(w => w.id === openId);
  const payee = payId != null && all.find(w => w.id === payId);
  const pays = cur ? salaryPayments.filter(p => p.workerId === cur.id).sort((a, b) => b.createdAt - a.createdAt) : [];

  const saveWorker = ({ name, salary, position, phone, note }) => form === 'new'
    ? addWorker(name, salary, { position, phone, note })
    : updateWorker(form.id, { name, salary, position, phone, note });
  const remove = (w) => {
    setMenuId(null);
    // Pul berilgan bo'lsa deleteWorker o'zi batafsil ogohlantiradi
    if (window.confirm(`${w.name} o'chirilsinmi?\n\nU endi dasturga ham kira olmaydi.`)) deleteWorker(w.id);
  };

  return (
    <div className="pg">
      <p className="rb-say">{sum('left') > 0 ? <>{label} uchun yana <b>{fmt(sum('left'))} so'm</b> oylik berish kerak.</> : sum('salary') > 0 ? <>{label} oyligi <b>hammaga berilgan</b>.</> : 'Hali hech kimning oyligi yozilmagan.'}</p>

      <div className="dr-mon">
        <button className="btn q" onClick={() => move(-1)} aria-label="Oldingi oy">‹</button><b>{label}</b><button className="btn q" onClick={() => move(1)} disabled={isNow} aria-label="Keyingi oy">›</button>
        {!isNow && <button className="rb-n" onClick={() => setMonth(thisMonth)}>Shu oyga qaytish</button>}
      </div>
      <div className="pg-bar">
        <button className="btn" onClick={() => setForm('new')}>Yangi ishchi</button>
        <input type="search" placeholder="Ismi, ishi yoki telefoni" value={search} onChange={e => setSearch(e.target.value)} />
        <ExcelExport filename="Ishchilar_oyligi" sheetName="Ishchilar" title={`Ishchilar oyligi, ${label}`}
          columns={[
            { header: 'Ism', value: w => w.name },
            { header: 'Lavozim', value: w => w.position || '' },
            { header: 'Telefon', value: w => w.phone || '' },
            { header: 'Oylik', value: w => w.salary },
            { header: 'Berildi', value: w => w.monthPaid },
            { header: 'Qoldi', value: w => w.left },
            { header: 'Izoh', value: w => w.note || '' },
          ]} rows={list} />
      </div>
      <div className="chips">{chips.map(([k, l, n]) => <button key={k} className={only === k ? 'on' : ''} onClick={() => setOnly(k)}>{l} <i>{n}</i></button>)}</div>

      {list.length === 0 ? <p className="sh-ok">{workers.length === 0 ? 'Hali ishchi yozilmagan.' : 'Bunday ishchi topilmadi.'}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Ishchi</th><th>Telefoni</th><th className="n">Oyligi</th><th className="n">Berildi</th><th className="n">Qoldi</th><th /></tr></thead>
            <tbody>
              {list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(w => (
                <tr key={w.id}>
                  <td className="h"><button className="rb-n" onClick={() => setOpenId(w.id)}>{w.name}</button><small>{[w.position, w.note].filter(Boolean).join(', ')}</small></td>
                  <td className={w.phone ? '' : 'e'} data-l="Telefoni">{w.phone ? <a href={`tel:${w.phone}`}>{w.phone}</a> : '—'}</td>
                  <td className="n" data-l="Oyligi">{w.salary > 0 ? fmt(w.salary) : 'Yozilmagan'}</td>
                  <td className="n" data-l="Berildi">{fmt(w.monthPaid)}</td>
                  <td className="n big" data-l="Qoldi">{w.left > 0 ? fmt(w.left) : w.salary > 0 ? <span className="ok">To'liq olgan</span> : '—'}</td>
                  <td className="a"><div className="rb-b">
                    {!(w.salary > 0) ? <button onClick={() => setForm(w)}>Oyligini yozish</button> : isNow && w.left > 0 && <button onClick={() => setPayId(w.id)}>Oylik berish</button>}
                    <div className="pg-m">
                      <button className="q" aria-expanded={menuId === w.id} onClick={() => setMenuId(menuId === w.id ? null : w.id)}>Yana</button>
                      {menuId === w.id && <><i onClick={() => setMenuId(null)} /><div>
                        <button onClick={() => { setMenuId(null); setOpenId(w.id); }}>Berilgan pullar</button>
                        <button onClick={() => { setMenuId(null); setForm(w); }}>Ma'lumotini o'zgartirish</button>
                        <button className="bad" onClick={() => remove(w)}>O'chirish</button>
                      </div></>}
                    </div>
                  </div></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>{list.length} ta ishchi</td><td /><td className="n" data-l="Oyligi">{fmt(sum('salary', list))}</td><td className="n" data-l="Berildi">{fmt(sum('monthPaid', list))}</td><td className="n" data-l="Qoldi">{fmt(sum('left', list))}</td><td /></tr></tfoot>
          </table>
          <Paginator total={list.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}
      {!isNow && <p className="pg-t">Eski oyni ko'ryapsiz. Oylik berish uchun shu oyga qayting: berilgan pul bugungi sana bilan yoziladi.</p>}

      {form && <WorkerForm title={form === 'new' ? 'Yangi ishchi' : form.name} onSave={saveWorker} onClose={() => setForm(null)}
        start={form === 'new' ? { name: '', salary: '', position: '', phone: '', note: '' } : { name: form.name, salary: form.salary > 0 ? String(form.salary) : '', position: form.position || '', phone: form.phone || '', note: form.note || '' }} />}
      {payee && <PayForm worker={payee} left={payee.left} balances={{ naqd: totalCashBalance, bank: totalBankBalance, click: totalClickBalance }} onPay={payWorker} onClose={() => setPayId(null)} />}

      {cur && (
        <Modal title={`${cur.name}ga berilgan pullar`} wide onClose={() => setOpenId(null)}>
          <p>{label}: {fmt(cur.monthPaid)} so'm berilgan, {fmt(cur.left)} qolgan.</p>
          {pays.length === 0 ? <p>Hali oylik berilmagan.</p> : (
            <table className="tb">
              <thead><tr><th>Sana</th><th className="n">Summa</th><th>Qayerdan</th><th>Izoh</th><th>Kim bergan</th><th /></tr></thead>
              <tbody>{pays.map(p => (
                <tr key={p.id}><td className="h">{p.date}</td><td className="n big" data-l="Summa">{fmt(p.amount)}</td><td data-l="Qayerdan">{chName(p.channel)}</td><td className={p.note ? '' : 'e'} data-l="Izoh">{p.note || '—'}</td><td data-l="Kim bergan">{p.paidBy || '—'}</td>
                  <td className="a"><div className="rb-b"><button className="q" onClick={() => { if (window.confirm(`${fmt(p.amount)} so'm oylik bekor qilinsinmi?\n\nPul kassaga qaytadi.`)) deleteSalaryPayment(p.id); }}>Bekor qilish</button></div></td></tr>
              ))}</tbody>
            </table>
          )}
        </Modal>
      )}
    </div>
  );
}
