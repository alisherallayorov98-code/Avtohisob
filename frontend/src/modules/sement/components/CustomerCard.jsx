// ─────────────────────────────────────────────────────────────────────────────
// Mijoz kartochkasi: bitta mijozning HAMMASI bir oynada — qarzi, avansi, olgan
// yuklari, sababi yozilmagan pullari. Har qatorda "Qayerdan?" — yozuvning manbasi.
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { customerSummary } from '../lib/customerSummary';
import { activityStatus } from '../lib/monitoring';
import { aktView, leftOf } from '../lib/aktView';
import { findCust } from '../lib/customerRef';
import { sortByDateDesc } from '../lib/dateRange';
import { takenAt } from '../lib/saleTime';
import { ticketOf } from '../lib/saleTicket';
import { BOT_ENABLED } from '../lib/features';
import { canOpen } from '../menu';
import AktSverka from './AktSverka';
import Modal from './Modal';
import NotifyModal from './NotifyModal';
import SourceModal from './SourceModal';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };
const PAY = { naqd: 'Naqd', bank: 'Bank', click: 'Click', nasiya: 'Qarzga', avans: 'Avansidan' };
const CAP = 50; // uzoq ishlagan mijozda yuzlab qator bor: birdan chizilsa, oyna sekin ochiladi

export default function CustomerCard({ name, onClose }) {
  const data = useData();
  const navigate = useNavigate();
  const { customers, appSettings, setMonitor, tgChatIdFor, tgLocationFor, recvRows, currentUser } = data;
  const role = currentUser?.role || '';
  const cust = findCust(customers, name);
  // Bazadagi mijoz topilsa uni beramiz — qidiruv customerId bo'yicha ketadi.
  const s = customerSummary(cust || name, data);
  const { since } = aktView(s);
  const act = cust?.monitored ? activityStatus(s, cust, Number(appSettings?.monitorDays) || 14) : null;
  const tgLinked = !!cust?.telegramChatId || (cust?.phone ? !!tgChatIdFor(cust.phone) : false);
  const deepLink = BOT_ENABLED && !tgLinked && cust?.linkCode ? `https://t.me/sementchiuzbot?start=${cust.linkCode}` : null;
  // Qo'lda belgilangan joy ustun, bo'lmasa botdan kelgani
  const loc = cust?.lat != null && cust?.lon != null ? { lat: cust.lat, lon: cust.lon } : (cust?.phone ? tgLocationFor(cust.phone) : null);

  const [tab, setTab] = useState('');
  const [all, setAll] = useState(false);
  const [notify, setNotify] = useState(false);
  const [akt, setAkt] = useState(false);
  const [source, setSource] = useState(null); // { kind, row }
  const go = (to) => { onClose(); navigate(to); };

  // Sotuv qaysi ro'yxatdan kelgan: tonnalab, eski "Sotilgan tonna" yoki kilolab — tahrir joyi har xil
  const kindOfSale = (r) => r._sklad ? 'sklad' : (data.salesRows || []).some(x => x.id === r.id) ? 'sale' : 'sold';
  const src = (kind, row) => <td className="a"><div className="rb-b"><button className="q" onClick={() => setSource({ kind, row })}>Qayerdan?</button></div></td>;
  const when = (r) => { const t = takenAt(r, s.sales); return <td className="h">{r.date || '—'}{t && <small title={t.title}>{t.factory ? `zavoddan ${t.time} da chiqqan` : t.time}</small>}</td>; };
  const tk = (r) => ticketOf(r, s.sales, recvRows);
  const cell = (label, v, cls = '') => <td className={`${v ? '' : 'e'} ${cls}`} data-l={label}>{v || '—'}</td>;

  const tabs = [
    ['sales', 'Olgan yuklari', s.sales],
    ['debts', 'Qarzlari', s.debts],
    ['advs', 'Avanslari', s.advs],
    ['unlinked', 'Sababi yozilmagan pul', s.unlinked || []],
    ['orders', 'Telegram zakazlari', s.orders],
  ].filter(t => t[2].length > 0);
  const now = tabs.find(t => t[0] === tab) || tabs[0];
  const sorted = now ? sortByDateDesc(now[2]) : [];
  const rows = all ? sorted : sorted.slice(0, CAP);

  const table = {
    sales: () => <>
      <thead><tr><th>Sana</th><th>Tiket</th><th className="n">Tonna</th><th className="n">1 tonna narxi</th><th className="n">Summa</th><th>To'lov</th><th /></tr></thead>
      <tbody>{rows.map(r => (
        <tr key={`${r._sklad ? 'k' : ''}${r.id}`}>{when(r)}{cell('Tiket', tk(r))}
          <td className="n" data-l="Tonna">{fmtT(r.tons)}</td><td className="n" data-l="1 tonna narxi">{fmt(r.pricePerTon)}</td>
          <td className="n big" data-l="Summa">{fmt(Number(r.tons || 0) * Number(r.pricePerTon || 0))}</td>
          <td data-l="To'lov">{PAY[r.paymentChannel] || r.paymentChannel || '—'}{r.note && <small>{r.note}</small>}</td>{src(kindOfSale(r), r)}</tr>
      ))}</tbody></>,
    debts: () => <>
      <thead><tr><th>Sana</th><th>Tiket</th><th className="n">Qarz</th><th className="n">To'lagani</th><th className="n">Qolgani</th><th>Izoh</th><th /></tr></thead>
      <tbody>{rows.map(r => { const left = leftOf(r); return (
        <tr key={r.id}>{when(r)}{cell('Tiket', tk(r))}
          <td className="n" data-l="Qarz">{fmt(r.amount)}</td><td className="n" data-l="To'lagani">{fmt(r.paid)}</td>
          <td className={`n big ${left > 0 ? 'bad' : ''}`} data-l="Qolgani">{left > 0 ? fmt(left) : "To'langan"}</td>{cell('Izoh', r.note)}{src('debt', r)}</tr>
      ); })}</tbody></>,
    advs: () => <>
      <thead><tr><th>Sana</th><th className="n">Bergan puli</th><th className="n">Ishlatilgani</th><th className="n">Qolgani</th><th>Izoh</th><th /></tr></thead>
      <tbody>{rows.map(r => { const left = leftOf(r, 'used'); return (
        <tr key={r.id}><td className="h">{r.date || '—'}</td><td className="n" data-l="Bergan puli">{fmt(r.amount)}</td><td className="n" data-l="Ishlatilgani">{fmt(r.used)}</td>
          <td className="n big" data-l="Qolgani">{left > 0 ? fmt(left) : 'Tugagan'}</td>{cell('Izoh', r.note)}{src('advance', r)}</tr>
      ); })}</tbody></>,
    // Sotuv, qarz yoki avansga ulanmagan, lekin shu mijozga yozilgan pullar
    unlinked: () => <>
      <thead><tr><th>Sana</th><th>Qayerda</th><th>Izoh</th><th className="n">Summa</th><th /></tr></thead>
      <tbody>{rows.map(r => { const plus = Number(r.amount) > 0; return (
        <tr key={`${r._ch}_${r.id}`}><td className="h">{r.date || '—'}</td><td data-l="Qayerda">{PAY[r._ch] || r._ch}</td>
          {cell('Izoh', r.desc && typeof r.desc === 'object' ? r.desc.latn : r.desc)}
          <td className={`n big ${plus ? 'in' : ''}`} data-l="Summa">{plus ? '+' : '−'}{fmt(Math.abs(Number(r.amount)))}</td>{src(r._ch === 'naqd' ? 'cash' : r._ch, r)}</tr>
      ); })}</tbody></>,
    orders: () => <>
      <thead><tr><th>Sana</th><th className="n">Tonna</th><th>Holati</th><th>Izoh</th></tr></thead>
      <tbody>{rows.map(o => <tr key={o.id}><td className="h">{o.date || '—'}</td><td className="n" data-l="Tonna">{fmtT(o.tons)}</td>{cell('Holati', o.status)}{cell('Izoh', o.note)}</tr>)}</tbody></>,
  };

  const text = s.qolganQarz > 0
    ? `Hurmatli ${name}! Sizning qoldiq qarzingiz: ${fmt(s.qolganQarz)} so'm. To'lov uchun rahmat.`
    : `Hurmatli ${name}!`;
  const tile = (label, value, note, cls = '') => <div><span>{label}</span><b className={cls}>{value}</b>{note && <em>{note}</em>}</div>;

  return (
    <>
      <Modal title={name} wide="xl" onClose={onClose}>
        {(cust?.phone || cust?.address || (BOT_ENABLED && tgLinked)) && <p>{cust.phone && <a href={`tel:${cust.phone}`}>{cust.phone}</a>}{cust.phone && cust.address && ', '}{cust.address}{BOT_ENABLED && tgLinked && '. Telegram botga ulangan'}</p>}
        <p className="ks-s">
          {s.qolganQarz > 0 ? <>Bizga <b className="bad">{fmt(s.qolganQarz)} so'm</b> qarzi bor.{since && <> Eng eskisi {since} kunidan.</>}</> : s.sales.length ? "Bizga qarzi yo'q." : "Bizga qarzi yo'q, hali yuk ham olmagan."}
          {s.qolganAvans > 0 && <> Bizda <b>{fmt(s.qolganAvans)} so'm</b> avansi turibdi.</>}
          {act && act.status.key !== 'ok' && act.daysSince !== null && <> Oxirgi marta {act.daysSince} kun oldin yuk olgan.</>}
        </p>
        <div className="pg-go">
          {s.qolganQarz > 0 && canOpen('/kassir', role) && <button className="btn" onClick={() => go(`/kassir?tab=kirim&mijoz=${encodeURIComponent(cust?.name || name)}`)}>Pul oldim</button>}
          <button className="btn q" onClick={() => setAkt(true)}>Akt sverka</button>
          {cust?.phone && <button className="btn q" onClick={() => setNotify(true)}>Xabar yozish</button>}
          {loc && <a className="btn q" href={`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lon}`} target="_blank" rel="noreferrer">Joyini ochish</a>}
          {cust && canOpen('/map', role) && <button className="btn q" onClick={() => go(`/map?mijoz=${cust.id}`)}>{loc ? "Joyini o'zgartirish" : 'Joyini belgilash'}</button>}
        </div>
        {deepLink && <p className="ks-s ks-e">Mijozni Telegram botga ulash havolasi: {deepLink} <button className="rb-n" onClick={() => navigator.clipboard.writeText(deepLink)}>Nusxa olish</button> <a className="rb-n" href={`https://t.me/share/url?url=${encodeURIComponent(deepLink)}`} target="_blank" rel="noreferrer">Yuborish</a></p>}

        <div className="sh-has ks-b ks-e">
          {tile('Qarzi', `${fmt(s.qolganQarz)} so'm`, s.totalQarz > 0 && `jami ${fmt(s.totalQarz)} dan`, s.qolganQarz > 0 ? 'bad' : '')}
          {tile('Avansi', `${fmt(s.qolganAvans)} so'm`)}
          {/* Qarzidan ko'p to'lagan puli na qarzda, na avansda ko'rinadi — aytilmasa "pulim qani?" deb so'raydi */}
          {s.ortiqchaTolov > 0 && tile("Ortiqcha to'lagani", `${fmt(s.ortiqchaTolov)} so'm`, 'qarzidan ko\'p bergan')}
          {tile('Jami olgan yuki', `${fmtT(s.totalTon)} tonna`, `${s.salesCount} marta`)}
          {tile('Yuk summasi', `${fmt(s.totalXarid)} so'm`)}
        </div>
        {cust && <label className="st-c"><input type="checkbox" checked={!!cust.monitored} onChange={() => setMonitor(cust.id, !cust.monitored, cust.monitorDays)} /><span>Kuzatib borish: {act ? act.threshold : Number(cust.monitorDays || appSettings?.monitorDays) || 14} kun yuk olmasa, dastur eslatadi</span></label>}

        {now && <>
          <div className="chips ks-e">{tabs.map(([k, l, list]) => <button key={k} className={k === now[0] ? 'on' : ''} onClick={() => { setTab(k); setAll(false); }}>{l} <i>{list.length}</i></button>)}</div>
          {now[0] === 'unlinked' && <p>Bu pullar shu mijozga yozilgan, lekin qaysi yuk yoki qarz uchun ekani ko'rsatilmagan. Kelgani {fmt(s.unlinkedIn)} so'm, ketgani {fmt(s.unlinkedOut)} so'm.</p>}
          <table className="tb">{table[now[0]]()}</table>
          {sorted.length > rows.length && <button className="sh-go" onClick={() => setAll(true)}>Yana {sorted.length - rows.length} tasini ko'rsatish</button>}
        </>}
      </Modal>
      {notify && <NotifyModal name={name} phone={cust?.phone || ''} defaultText={text} onClose={() => setNotify(false)} />}
      {source && <SourceModal kind={source.kind} row={source.row} onClose={() => setSource(null)} />}
      {akt && <AktSverka name={name} s={s} recvRows={recvRows} company={appSettings?.appName} onClose={() => setAkt(false)} />}
    </>
  );
}
