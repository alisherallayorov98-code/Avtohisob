// Sozlamalar → Nusxa olish: kompyuterga arxiv, bitta faylga nusxa va fayldan tiklash.
import { api } from '../../api';
import ArchiveSettings from '../ArchiveSettings';

const KNOWN = ['debt_rows', 'customers', 'sales_rows', 'cash_rows', 'recv_rows', 'workers', 'advance_rows'];

const download = async () => {
  try {
    const state = await api.getState();
    const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `sement-zaxira-${new Date().toLocaleDateString('ru-RU')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    alert("Nusxa olinmadi. Internetni tekshirib, qayta urinib ko'ring.");
    return false;
  }
};

// Tiklash — eng xavfli amal: butun ma'lumot almashadi. Shuning uchun avval fayl tekshiriladi,
// ichida nima borligi ko'rsatiladi, keyin hozirgi holat ham faylga olinadi.
const restore = async (file) => {
  let data;
  try { data = JSON.parse(await file.text()); } catch { alert("Bu fayl nusxa emas yoki buzilgan."); return; }
  if (!data || typeof data !== 'object' || Array.isArray(data) || KNOWN.filter(k => Array.isArray(data[k])).length < 2) {
    alert("Bu fayl shu dasturning nusxasi emas.\n\n\"Nusxani yuklab olish\" tugmasi bilan olingan faylni tanlang."); return;
  }
  const n = (k) => (Array.isArray(data[k]) ? data[k].length : 0);
  if (!window.confirm(`DIQQAT! Hozirgi HAMMA ma'lumot o'chib, o'rniga shu fayldagisi keladi:\n\nMijozlar: ${n('customers')}\nQarzlar: ${n('debt_rows')}\nSotuvlar: ${n('sales_rows')}\nOlingan yuklar: ${n('recv_rows')}\nNaqd pul yozuvlari: ${n('cash_rows')}\n\nBuni orqaga qaytarib bo'lmaydi. Davom etasizmi?`)) return;
  if (window.confirm("Avval hozirgi ma'lumotni ham faylga olib qo'yaylikmi?\n\nMaslahat: ha deng. Fayl noto'g'ri chiqsa, qaytish mumkin bo'ladi.")) {
    if (!await download()) return; // nusxa olinmasa, eskisini o'chirmaymiz
  }
  try {
    const r = await api.saveState(data);
    if (r?.ok === false) return;
    alert("Ma'lumot tiklandi. Sahifa yangilanadi.");
    window.location.reload();
  } catch (err) {
    alert(`Tiklanmadi: ${err?.message || 'server javob bermadi'}`);
  }
};

export default function Backup({ say }) {
  return (
    <>
      <p className="rb-say">Hamma yozuv serverda turadi. <b>O'zingizda ham nusxa saqlang</b>, ko'ngil xotirjam bo'ladi.</p>
      <ArchiveSettings />
      <section className="pg-f">
        <h2>Bitta faylga nusxa olish</h2>
        <p className="pg-t">Hamma ma'lumot bitta faylga tushadi. Uni fleshkaga saqlab qo'ying. Kerak bo'lsa, shu fayldan hammasini qaytarish mumkin.</p>
        <button className="btn" onClick={async () => { if (await download()) say('Fayl yuklab olindi'); }}>Nusxani yuklab olish</button>
      </section>
      <section className="pg-f">
        <h2>Fayldan tiklash</h2>
        <p className="pg-t"><b className="bad">Ehtiyot bo'ling:</b> hozirgi hamma ma'lumot o'chib, o'rniga fayldagisi keladi. Faqat ma'lumot yo'qolganda ishlating.</p>
        <label className="btn q bad">Nusxa faylini tanlash<input type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) restore(f); }} /></label>
      </section>
    </>
  );
}
