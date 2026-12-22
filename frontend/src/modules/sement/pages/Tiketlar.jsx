import { useState } from 'react';
import { useData } from '../context/DataContext';
import { parseNum } from '../lib/parseNum';
import { ticketUse } from '../lib/ticketUse';
import Modal from '../components/Modal';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');
const dayOf = (ts) => ts ? new Date(ts).toLocaleDateString('ru-RU') : '';

const CEMENT_MARKS = [
  '42.5H в россып', '42.5H в мешках',
  '32.5H в россып', '32.5H в мешках',
  '42.5N в россып', '42.5N в мешках',
];

const LOG_MAX = 100;     // bitta tiket oynasida ko'rsatiladigan yuk
const CLOSED_MAX = 50;   // yopilganlar yildan yilga to'planadi — qolgani qidiruvdan topiladi

export default function Tiketlar() {
  const { tickets, addTicket, closeTicket, reopenTicket, deleteTicket, recvRows, salesRows } = useData();

  const [form, setForm]     = useState({ number: '', marka: '', totalTonna: '' });
  const [addOpen, setAddOpen] = useState(false);
  const [closed, setClosed] = useState(false);
  const [search, setSearch] = useState('');
  const [menuId, setMenuId] = useState(null);
  const [detail, setDetail] = useState(null);

  const q = search.trim().toLowerCase();
  const all = tickets.map(t => {
    const use = ticketUse(t, recvRows, salesRows), total = Number(t.totalTonna || 0);
    return { ...t, ...use, total, left: total - use.used };
  });
  const open = all.filter(t => t.status === 'open');
  const found = all.filter(t => (t.status !== 'open') === closed && (!q || t.number.toLowerCase().includes(q) || t.marka.toLowerCase().includes(q)));
  const list = closed ? found.slice(0, CLOSED_MAX) : found;
  const left = open.reduce((s, t) => s + Math.max(0, t.left), 0);

  const handleAdd = (e) => {
    e.preventDefault();
    const n = form.number.trim();
    const m = form.marka.trim();
    // parseNum + musbat tekshiruvi: "12,5" NaN berardi, manfiy tonna esa
    // `!t` shartidan o'tib ketib, qoldig'i manfiy tiket yaratardi.
    const t = parseNum(form.totalTonna);
    if (!n || !m) { alert('Tiket raqami va markasini yozing.'); return; }
    if (!(t > 0)) { alert("Tonna 0 dan katta bo'lishi kerak."); return; }
    if (!addTicket(n, m, t)) return;   // rad etilsa forma tozalanmasin
    setForm({ number: '', marka: '', totalTonna: '' });
    setAddOpen(false);
  };

  const remove = (t) => {
    setMenuId(null);
    if (window.confirm(`${t.number} tiketi o'chirilsinmi?\n\nYuklar o'chmaydi, faqat tiket o'chadi.`)) deleteTicket(t.id);
  };
  const showForm = addOpen || tickets.length === 0;
  const cur = detail && all.find(t => t.id === detail);

  return (
    <div className="pg">
      <p className="rb-say">{open.length > 0 ? <><b>{open.length} ta</b> ochiq tiket bor, ulardan yana <b>{fmt(left)} tonna</b> olsa bo'ladi.</> : "Ochiq tiket yo'q."}</p>

      {tickets.length > 0 && <div className="pg-bar"><button className="btn" aria-expanded={showForm} onClick={() => setAddOpen(!addOpen)}>Yangi tiket</button></div>}
      {showForm && (
        <form className="pg-f" onSubmit={handleAdd}>
          <h2>Yangi tiket</h2>
          <div className="ld-p">
            <label>Tiket raqami<input value={form.number} onChange={e => setForm({ ...form, number: e.target.value })} placeholder="masalan A26008982" /></label>
            <label className="c">Marka<input list="tk-marka" value={form.marka} onChange={e => setForm({ ...form, marka: e.target.value })} placeholder="tanlang yoki yozing" /></label>
            <datalist id="tk-marka">{CEMENT_MARKS.map(m => <option key={m} value={m} />)}</datalist>
            <label>Necha tonna<input type="number" step="0.01" value={form.totalTonna} onChange={e => setForm({ ...form, totalTonna: e.target.value })} placeholder="masalan 500" /></label>
          </div>
          <div className="pg-go"><button type="submit" className="btn">Saqlash</button></div>
        </form>
      )}

      <div className="chips">
        <button className={!closed ? 'on' : ''} onClick={() => setClosed(false)}>Ochiq <i>{open.length}</i></button>
        <button className={closed ? 'on' : ''} onClick={() => setClosed(true)}>Yopilgan <i>{all.length - open.length}</i></button>
      </div>
      <div className="pg-bar"><input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Tiket raqami yoki marka" /></div>

      {list.length === 0 ? <p className="sh-ok">{q ? 'Bunday tiket topilmadi.' : closed ? "Yopilgan tiket yo'q." : "Ochiq tiket yo'q."}</p> : (
        <table className="tb">
          <thead><tr><th>Tiket</th><th className="n">Jami tonna</th><th className="n">Olingan</th><th className="n">Qolgan</th><th /><th>{closed ? 'Yopilgan' : 'Ochilgan'}</th><th /></tr></thead>
          <tbody>
            {list.map(t => {
              const pct = t.total ? Math.max(0, Math.min(100, Math.round(t.used / t.total * 100))) : 0;
              return (
                <tr key={t.id}>
                  <td className="h"><button className="rb-n" onClick={() => setDetail(t.id)}>{t.number}</button><small>{t.marka}</small></td>
                  <td className="n" data-l="Jami tonna">{fmt(t.total)}</td>
                  <td className="n" data-l="Olingan">{fmt(t.used)}</td>
                  <td className={`n big ${t.left <= 0 && !closed ? 'bad' : ''}`} data-l="Qolgan">{t.left < 0 ? `${fmt(-t.left)} ortiq olingan` : t.left === 0 ? 'Tugadi' : fmt(t.left)}</td>
                  <td className="tk-c"><div className="tk-b"><i className={pct >= 80 ? 'q' : ''} style={{ width: `${pct}%` }} /></div></td>
                  <td data-l={closed ? 'Yopilgan' : 'Ochilgan'}>{dayOf(closed ? t.closedAt : t.createdAt) || '—'}</td>
                  <td className="a"><div className="rb-b">
                    <button onClick={() => setDetail(t.id)}>Yuklari</button>
                    {closed ? <button onClick={() => reopenTicket(t.id)}>Qayta ochish</button> : <button onClick={() => closeTicket(t.id)}>Yopish</button>}
                    <div className="pg-m">
                      <button className="q" aria-expanded={menuId === t.id} onClick={() => setMenuId(menuId === t.id ? null : t.id)}>Yana</button>
                      {menuId === t.id && <><i onClick={() => setMenuId(null)} /><div><button className="bad" onClick={() => remove(t)}>O'chirish</button></div></>}
                    </div>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {found.length > list.length && <p className="pg-t">Yana {found.length - list.length} ta yopilgan tiket bor. Keragini qidiruvdan toping.</p>}

      {cur && (
        <Modal title={`${cur.number} tiketi`} wide onClose={() => setDetail(null)}>
          <p>{cur.marka}. Jami {fmt(cur.total)} tonna, olingan {fmt(cur.used)}, qolgan {fmt(cur.left)}.</p>
          {cur.loads.length === 0 ? <p>Bu tiket bo'yicha hali yuk yo'q. "Olingan tonna"da yuk yozganda "Tiket raqami" joyiga {cur.number} deb yozing, shu yerda o'zi chiqadi.</p> : (
            <table className="tb">
              <thead><tr><th>Yuk</th><th>Sana</th><th className="n">Tonna</th></tr></thead>
              <tbody>{cur.loads.slice(0, LOG_MAX).map(l => <tr key={l.id}><td className="h">{l.info || '—'}</td><td data-l="Sana">{l.date}</td><td className="n big" data-l="Tonna">{fmt(l.tons)}</td></tr>)}</tbody>
            </table>
          )}
          {cur.loads.length > LOG_MAX && <p>Oxirgi {LOG_MAX} ta yuk ko'rsatildi, jami {cur.loads.length} ta.</p>}
        </Modal>
      )}
    </div>
  );
}
