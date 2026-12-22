// Sozlamalar → Xodimlar: kim kiradi, nimani ko'radi, paroli bormi.
import { useState } from 'react';
import { useData } from '../../context/DataContext';
import { BOT_ENABLED } from '../../lib/features';
import { sameName } from '../../lib/customerRef';
import { passwordProblem } from '../../lib/password';
import Modal from '../Modal';

const ROLES = [
  ['admin', 'Rahbar', "Hamma sahifani ko'radi, xodim va sozlamalarni o'zgartiradi."],
  ['kassir', 'Kassir', 'Kassada sotadi. Har sotuvda chek chiqaradi.'],
  ['sotuvchi', 'Sotuvchi', 'Ulgurji sotadi. Chek chiqarish shart emas.'],
  ['omborchi', 'Omborchi', 'Faqat ombor va yuk qabul qilish.'],
];
const roleOf = (r) => ROLES.find(x => x[0] === (r || 'sotuvchi')) || ['', r, ''];
const hasPass = (w) => !!(w.password || w.hasPassword);

function WorkerForm({ worker, onClose, say }) {
  const { workers, warehouses, addWorker, updateWorker, currentUser } = useData();
  const [f, setF] = useState({ name: worker?.name || '', role: worker?.role || 'sotuvchi', warehouseId: worker?.warehouseId || '', position: worker?.position || '', password: '' });
  const set = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }));

  const save = (e) => {
    e.preventDefault();
    const name = f.name.trim(), password = f.password.trim();
    if (!name) { alert('Ismini yozing.'); return; }
    if (!worker && workers.some(w => sameName(w.name, name))) { alert(`"${name}" degan xodim bor. Kirishda ism so'raladi, shuning uchun boshqacharoq yozing. Masalan: ${name} 2`); return; }
    const bad = !worker || password ? passwordProblem(password, name) : '';
    if (bad) { alert(bad); return; }
    const wasAdmin = worker?.role === 'admin';
    if (wasAdmin && f.role !== 'admin') {
      if (workers.filter(w => w.role === 'admin').length < 2) { alert("Bu yagona rahbar. Avval boshqa xodimni rahbar qiling, bo'lmasa sozlamalarga hech kim kira olmay qoladi."); return; }
      if (sameName(worker.name, currentUser?.name) && !window.confirm("Siz o'zingizni rahbarlikdan olyapsiz. Keyin bu sahifaga kira olmaysiz. Davom etasizmi?")) return;
    }
    if (!wasAdmin && f.role === 'admin' && !window.confirm(`${name} rahbar bo'lsinmi?\n\nU hamma pulni ko'radi, xodimlarni va parollarni o'zgartira oladi.`)) return;

    const rest = { role: f.role, warehouseId: f.warehouseId, position: f.position.trim() };
    if (worker) updateWorker(worker.id, password ? { ...rest, password } : rest);
    else if (addWorker(name, 0, { ...rest, password }) === false) return;
    say(worker ? 'Saqlandi' : `${name} qo'shildi`);
    onClose();
  };

  return (
    <Modal title={worker ? worker.name : 'Yangi xodim'} onClose={onClose}>
      <form onSubmit={save}>
        <div className="ld-p">
          {!worker && <label className="c">Ismi (kirishda shu ism yoziladi)<input value={f.name} onChange={set('name')} autoComplete="off" autoFocus /></label>}
          <label className="c">{worker && hasPass(worker) ? "Yangi parol (o'zgarmasa bo'sh qoldiring)" : 'Parol (kamida 6 ta belgi)'}<input value={f.password} onChange={set('password')} autoComplete="off" /></label>
        </div>
        <div className="ld-p">
          <label>Lavozimi<select value={f.role} onChange={set('role')}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Ombori<select value={f.warehouseId} onChange={set('warehouseId')}><option value="">Tanlanmagan</option>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label>Izoh<input value={f.position} onChange={set('position')} placeholder="Masalan: katta sotuvchi" /></label>
        </div>
        <p className="pf-t">{roleOf(f.role)[2]}</p>
        {BOT_ENABLED && worker && <BotLink worker={worker} say={say} />}
        <div className="pg-go"><button className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}

function BotLink({ worker, say }) {
  const { updateWorker } = useData();
  const [code, setCode] = useState(worker.linkCode || '');
  const make = () => { const c = Math.random().toString(36).slice(2, 10).toUpperCase(); updateWorker(worker.id, { linkCode: c }); setCode(c); };
  return <p className="pf-t">Telegram: {worker.telegramChatId ? 'ulangan' : 'ulanmagan'}. {code
    ? <button type="button" className="rb-n" onClick={() => { navigator.clipboard.writeText(`https://t.me/sementchiuzbot?start=${code}`); say('Havola nusxalandi'); }}>Havolani nusxalash</button>
    : <button type="button" className="rb-n" onClick={make}>Havola yaratish</button>}</p>;
}

export default function Workers({ say }) {
  const { workers, warehouses, deleteWorker, currentUser } = useData();
  const [open, setOpen] = useState(null); // 'new' | xodim
  const none = workers.filter(w => !hasPass(w));

  const remove = (w) => {
    if (sameName(w.name, currentUser?.name)) { alert("O'zingizni o'chira olmaysiz."); return; }
    if (w.role === 'admin' && workers.filter(x => x.role === 'admin').length < 2) { alert("Yagona rahbarni o'chirib bo'lmaydi."); return; }
    if (window.confirm(`${w.name} o'chirilsinmi?\n\nU dasturga kira olmaydi. Yozgan ishlari joyida qoladi.`) && deleteWorker(w.id) !== false) say("O'chirildi");
  };

  return (
    <>
      <p className="rb-say">Dasturga <b>{workers.length - none.length} ta xodim</b> kira oladi.{none.length > 0 && <> <b className="bad">{none.length} tasida</b> parol yo'q, ular kira olmaydi.</>}</p>
      <div className="pg-bar"><button className="btn" onClick={() => setOpen('new')}>Yangi xodim</button></div>
      <table className="tb">
        <thead><tr><th>Xodim</th><th>Lavozimi</th><th>Ombori</th><th>Parol</th><th /></tr></thead>
        <tbody>
          {workers.map(w => (
            <tr key={w.id}>
              <td className="h">{w.name}{w.position && <small>{w.position}</small>}</td>
              <td data-l="Lavozimi">{roleOf(w.role)[1]}</td>
              <td data-l="Ombori">{warehouses.find(x => x.id === w.warehouseId)?.name || '—'}</td>
              <td data-l="Parol" className={hasPass(w) ? '' : 'bad'}>{hasPass(w) ? "Qo'yilgan" : "Yo'q"}</td>
              <td className="a"><div className="rb-b">
                <button onClick={() => setOpen(w)}>{hasPass(w) ? "O'zgartirish" : "Parol qo'yish"}</button>
                <button className="q" onClick={() => remove(w)}>O'chirish</button>
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
      {open && <WorkerForm worker={open === 'new' ? null : open} onClose={() => setOpen(null)} say={say} />}
    </>
  );
}
