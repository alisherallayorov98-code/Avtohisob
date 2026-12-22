// ─────────────────────────────────────────────────────────────────────────────
// AVTOMATIK ARXIV sozlamalari — Sozlamalar → Nusxa olish bo'limida.
//
// Mijoz bir marta papkani tanlaydi (masalan D:\sementchi.uz), davrni belgilaydi
// va shundan keyin hech narsa qilmaydi: har ochilganda arxiv o'zi yoziladi.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from 'react';
import { useData } from '../context/DataContext';
import {
  isSupported, pickFolder, getFolder, hasFolder, folderName, forgetFolder,
} from '../lib/archiveWriter';
import { runArchive } from '../lib/archiveRun';
import {
  getPeriod, setPeriod, getLastTs, setLastTs, isEnabled, setEnabled,
} from '../hooks/useAutoArchive';

const PERIODS = [
  { v: 'daily',   label: 'Har kuni' },
  { v: 'weekly',  label: 'Har hafta' },
  { v: 'monthly', label: 'Har oy' },
];

const fmtTime = (ts) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');

export default function ArchiveSettings() {
  const data = useData();
  const [supported]  = useState(isSupported());
  const [folder,     setFolder]     = useState('');
  const [granted,    setGranted]    = useState(false);
  const [period,     setPeriodState] = useState(getPeriod());
  const [enabled,    setEnabledState] = useState(isEnabled());
  const [lastTs,     setLastTsState] = useState(getLastTs());
  const [busy,       setBusy]       = useState(false);
  const [progress,   setProgress]   = useState(null);
  const [msg,        setMsg]        = useState('');
  const [err,        setErr]        = useState('');

  // Papka holatini o'qish
  useEffect(() => {
    (async () => {
      if (!isSupported()) return;
      if (await hasFolder()) {
        setFolder(await folderName());
        setGranted(!!(await getFolder(false)));
      }
    })();
  }, []);

  const choose = async () => {
    setErr(''); setMsg('');
    try {
      const dir = await pickFolder();
      setFolder(dir.name);
      setGranted(true);
      setMsg(`Papka tanlandi: ${dir.name}`);
    } catch (e) {
      // Foydalanuvchi oynani yopsa — bu xato emas
      if (e?.name !== 'AbortError') setErr(e?.message || "Papka tanlanmadi");
    }
  };

  const runNow = async () => {
    setErr(''); setMsg(''); setBusy(true);
    try {
      // ask=true: bu foydalanuvchi bosgan tugma, brauzer ruxsat so'rashi mumkin
      const dir = await getFolder(true);
      if (!dir) { setErr("Papkaga ruxsat berilmadi. Qaytadan tanlang."); return; }
      setGranted(true);
      const res = await runArchive(dir, data, {
        onProgress: (done, total, label) => setProgress({ done, total, label }),
        fullState: data.snapshot || null,
      });
      const now = Date.now();
      setLastTs(now); setLastTsState(now);
      setMsg(
        `Tayyor. Papkaga ${res.days} ta kunlik, ${res.months} ta oylik va ${res.years} ta yillik fayl yozildi.` +
        (res.skipped ? ` Qolgan ${res.skipped} kun avvaldan bor.` : '')
      );
    } catch (e) {
      setErr(e?.message || 'Papkaga yozilmadi');
    } finally {
      setBusy(false); setProgress(null);
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Papka uzilsinmi?\n\nIchidagi fayllar qoladi, dastur unga yozishni to'xtatadi.")) return;
    await forgetFolder();
    setFolder(''); setGranted(false); setMsg('Papka uzildi.');
  };

  if (!supported) return (
    <section className="pg-f">
      <h2>Kompyuterga Excel qilib yozib borish</h2>
      <p className="ks-s q">Bu ishni shu brauzer qila olmaydi. Kompyuterda <b>Chrome</b> yoki <b>Edge</b> orqali kiring.</p>
    </section>
  );

  return (
    <section className="pg-f">
      <h2>Kompyuterga Excel qilib yozib borish</h2>
      <p className="pg-t">Papkani bir marta tanlaysiz. Keyin dastur ochilganda hamma yozuv o'sha papkaga Excel bo'lib o'zi yozib boriladi.</p>
      {folder ? <p className="ks-s">Papka: <b>{folder}</b>. {lastTs ? `Oxirgi marta ${fmtTime(lastTs)} da yozilgan.` : 'Hali yozilmagan.'}</p>
        : <p className="ks-s">Papka hali tanlanmagan. Maslahat: D diskda <b>sementchi</b> degan papka ochib, shuni tanlang.</p>}
      {folder && !granted && <p className="ks-s q ks-e"><b>Brauzer ruxsat so'rayapti.</b> "Hozir yozish"ni bosing va ruxsat bering.</p>}

      <div className="pg-go ks-e">
        {folder && <button className="btn" onClick={runNow} disabled={busy}>{busy ? 'Yozilyapti…' : 'Hozir yozish'}</button>}
        <button className={folder ? 'btn q' : 'btn'} onClick={choose} disabled={busy}>{folder ? 'Boshqa papka' : 'Papkani tanlash'}</button>
        {folder && <button className="rb-n" onClick={disconnect} disabled={busy}>Papkani uzish</button>}
      </div>
      {busy && progress && <div className="ks-e"><div className="tk-b"><i style={{ width: `${Math.round(progress.done / progress.total * 100)}%` }} /></div><p className="pg-t">{progress.total} tadan {progress.done} tasi: {progress.label}</p></div>}
      {msg && <p className="ks-s ks-e" role="status">{msg}</p>}
      {err && <p className="ks-s q ks-e" role="alert"><b>{err}</b></p>}

      <label className="st-c"><input type="checkbox" checked={enabled} onChange={e => { setEnabled(e.target.checked); setEnabledState(e.target.checked); }} /><span><b>O'zi yozib borsin</b><small>Dastur ochilganda, vaqti kelgan bo'lsa.</small></span></label>
      {enabled && <div className="chips">{PERIODS.map(p => <button key={p.v} className={period === p.v ? 'on' : ''} onClick={() => { setPeriod(p.v); setPeriodState(p.v); }}>{p.label}</button>)}</div>}

      <details className="st-d">
        <summary>Papkada nima bo'ladi?</summary>
        <p>Har yil uchun alohida papka, ichida oylar, oylar ichida kunlar. Har bir Excel faylda kassa, bank, sotuv, qarzlar va boshqalar alohida varaqda turadi. "00-UMUMIY" papkasida mijozlar ro'yxati va hamma ma'lumotning nusxasi bo'ladi.</p>
        <p>Eski kunlar qayta yozilmaydi, faqat oxirgi 7 kun yangilanadi. Dastur papkadagi fayllarni o'chirmaydi.</p>
      </details>
    </section>
  );
}
