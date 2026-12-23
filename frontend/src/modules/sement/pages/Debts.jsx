import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { useNavigate } from '../router';
import { canOpen } from '../menu';
import { useData } from '../context/DataContext';
import NotifyModal from '../components/NotifyModal';
import CustomerCard from '../components/CustomerCard';
import DateRangeFilter from '../components/DateRangeFilter';
import { filterByRange, parseRu, todayISO } from '../lib/dateRange';
import Paginator from '../components/Paginator';
import { custKey, findCust } from '../lib/customerRef';
import { groupDebts, statusOf } from '../lib/debtGrouping';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');

const daysSince = (ts) => ts ? Math.floor((Date.now() - ts) / 86400000) : null;

// Qarz yoshi darajasi (kunlar bo'yicha)
function ageLevel(days) {
  if (days === null) return 0;
  if (days < 30)  return 0; // normal
  if (days < 60)  return 1; // sariq
  if (days < 90)  return 2; // to'q sariq
  return 3;                  // qizil
}

// ─── ASOSIY KOMPONENT ────────────────────────────────────────────────────────
export default function Debts() {
  const navigate = useNavigate();
  const { debtRows, totalDebts, customers, currentUser,
          advanceBalanceOf, payDebtFromAdvance, cancelPayment } = useData();

  const [reminder, setReminder] = useState(null);
  const [search,   setSearch]   = useState('');
  const [range,    setRange]    = useState({ from: '', to: '' });
  const [filter,   setFilter]   = useState('open');
  const [page,     setPage]     = useState(1);
  // To'lov tarixi modali uchun GURUH KALITI saqlanadi (mijoz nomi emas).
  // Guruhlash normallashtirilgan ism yoki customerId bo'yicha ketadi, ya'ni
  // kalit "Ali aka" emas, "ali aka" yoki "#123". Nom saqlanganda groupMap[...]
  // hech qachon topilmay, tarix oynasi bo'sh ochilardi.
  const [historyKey, setHistoryKey] = useState(null);
  const [card,     setCard]     = useState(null);
  const PAGE_SIZE = 100;

  // ── Guruhlash ─────────────────────────────────────────────────────────────
  // Qidiruv normallashtirilgan ism bo'yicha: "ali" yozilganda "Ali aka" ham,
  // apostrof/probel farqi bilan yozilgan variant ham topiladi.
  // String(...) — customer maydoni bo'sh qatorda .toLowerCase() xato berardi.
  const searchKey = custKey(search);
  const allRows = filterByRange(debtRows, range)
    .filter(r => !searchKey || custKey(r.customer).includes(searchKey))
    .slice().reverse();

  // Guruh kaliti — normallashtirilgan ism (yoki customerId): aks holda "Ali aka"
  // va "ali aka " bir mijozning qarzini ikki qatorga bo'lib ko'rsatardi.
  // Guruhlash mantiqi lib/debtGrouping.js da (sof funksiya, testlar bilan)
  const groups = groupDebts(allRows);
  const groupMap = Object.fromEntries(groups.map(g => [g.key, g]));
  groups.forEach(g => {
    g.debtDays = g.remaining > 0 && g.oldestUnpaidAt ? daysSince(g.oldestUnpaidAt) : null;
    g.level    = g.remaining > 0 ? ageLevel(g.debtDays) : 0;
  });

  const groupList = groups.filter(g => {
    const st = statusOf(g);
    return (filter === 'open' && g.remaining > 0) || filter === st ||
      (filter === 'alert30' && g.debtDays >= 30) ||
      (filter === 'alert60' && g.debtDays >= 60) ||
      (filter === 'alert90' && g.debtDays >= 90);
  }).sort((a, b) => b.remaining - a.remaining);

  useEffect(() => { setPage(1); }, [search, filter, range.from, range.to]);
  const pagedGroups = groupList.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // ── Statistika ─────────────────────────────────────────────────────────────
  const allGroups = groups;
  const cnt30  = allGroups.filter(g => g.debtDays >= 30).length;
  const cnt60  = allGroups.filter(g => g.debtDays >= 60).length;
  const cnt90  = allGroups.filter(g => g.debtDays >= 90).length;

  // ── Eslatma ───────────────────────────────────────────────────────────────
  const openReminder = (g) => {
    const phone = findCust(customers, g.customer)?.phone || '';
    const text  = `Hurmatli ${g.customer}! Sizning qoldiq qarzingiz ${fmt(g.remaining)} so'm. Iltimos, to'lovni amalga oshiring. Rahmat!`;
    setReminder({ name: g.customer, phone, text });
  };

  // ── Excel ─────────────────────────────────────────────────────────────────
  const exportRows = groupList.filter(g => g.remaining > 0).map(g => ({
    customer:      g.customer,
    totalAmount:   g.totalAmount,
    totalPaid:     g.totalPaid,
    remaining:     g.remaining,
    debtDays:      g.debtDays ?? 0,
    lastPayment:   g.lastPaymentStr,
    phone:         findCust(customers, g.customer)?.phone || '',
  }));

  const isAdmin = currentUser?.role === 'admin';
  const isPay = canOpen('/kassir', currentUser?.role || '');
  const sumOf = (l) => l.reduce((s, g) => s + Math.max(0, g.remaining), 0);
  const open = groups.filter(g => g.remaining > 0);
  const FILTERS = [
    ['open', 'Hamma qarzdorlar', open.length],
    ['alert30', '30 kundan oshgan', cnt30], ['alert60', '60 kundan oshgan', cnt60], ['alert90', '90 kundan oshgan', cnt90],
    ['partial', "Bir qismini to'lagan", groups.filter(g => statusOf(g) === 'partial').length],
    ['none', "Hech to'lamagan", groups.filter(g => statusOf(g) === 'none').length],
    ['full', "To'lab bo'lgan", groups.filter(g => statusOf(g) === 'full').length],
  ].filter(([k, , n]) => k === 'open' || n > 0 || filter === k);

  const excel = () => {
    if (!exportRows.length) { alert("Ro'yxatda qarzdor yo'q."); return; }
    const ws = XLSX.utils.json_to_sheet(exportRows.map(r => ({
      'Mijoz': r.customer, 'Telefon': r.phone, "Qarz (so'm)": r.totalAmount, "To'landi (so'm)": r.totalPaid,
      "Qolgan (so'm)": r.remaining, 'Necha kun': r.debtDays, "Oxirgi to'lov": r.lastPayment,
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Qarzdorlar');
    XLSX.writeFile(wb, `qarzdorlar-${todayISO()}.xlsx`);
  };

  // To'lovlar tarixi: sana bo'yicha (jadvaldagi "Oxirgi to'lov" bilan bir xil qoida), teng bo'lsa id
  const hist = historyKey ? groupMap[historyKey] : null;
  const rank = (p) => { const t = parseRu(p.date); return Number.isNaN(t) ? (Number(p.id) || 0) : t; };
  const payments = (hist?.allPayments || []).slice().sort((a, b) => (rank(b) - rank(a)) || ((Number(b.id) || 0) - (Number(a.id) || 0)));

  return (
    <div className="pg">
      <p className="rb-say">
        {totalDebts > 0 ? <>Bizga jami <b>{fmt(totalDebts)} so'm</b> qarz.{cnt30 > 0 && <> <b className="bad">{cnt30} ta mijoz bir oydan oshdi.</b></>}</> : "Hech kim bizga qarz emas."}
      </p>

      <div className="chips">
        {FILTERS.map(([k, l, n]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l} <i>{n}</i></button>)}
      </div>
      <div className="pg-bar">
        <input type="search" placeholder="Mijoz ismi" value={search} onChange={e => setSearch(e.target.value)} />
        <button className="btn q" onClick={excel}>Excelga olish</button>
      </div>
      <DateRangeFilter value={range} onChange={setRange} label="Qarz olgan kuni" />

      {groupList.length === 0 ? <p className="sh-ok">{search ? 'Bunday mijoz topilmadi.' : "Bu ro'yxat bo'sh."}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Mijoz</th><th className="n">Qolgan qarzi</th><th className="n">Jami olgan</th><th className="n">To'lagan</th><th>Necha kun</th><th>Oxirgi to'lov</th><th /></tr></thead>
            <tbody>
              {pagedGroups.map(g => {
                const phone = findCust(customers, g.customer)?.phone || '';
                const owes = g.remaining > 0;
                // Qarzi ham, avansi ham bor eski yozuvlar (yangi sotuvda avans o'zi yechiladi)
                const adv = owes ? advanceBalanceOf(g.customer) : 0;
                return (
                  <tr key={g.key}>
                    <td className="h"><button className="rb-n" onClick={() => setCard(g.customer)}>{g.customer}</button><small>{phone || "Telefoni yo'q"}</small></td>
                    <td className="n big" data-l="Qolgan qarzi">{owes ? fmt(g.remaining) : <span className="ok">To'lab bo'lgan</span>}{adv > 0 && <small>bizda puli bor: {fmt(adv)}</small>}</td>
                    <td className="n" data-l="Jami olgan">{fmt(g.totalAmount)}</td>
                    <td className={`n ${g.totalPaid > 0 ? '' : 'e'}`} data-l="To'lagan">{g.totalPaid > 0 ? fmt(g.totalPaid) : '—'}</td>
                    <td data-l="Necha kun" className={owes && g.level > 0 ? 'bad' : ''}>{owes && g.debtDays !== null ? `${g.debtDays} kun` : '—'}</td>
                    <td className={g.lastPaymentStr === '—' ? 'e' : ''} data-l="Oxirgi to'lov">{g.lastPaymentStr}</td>
                    <td className="a"><div className="rb-b">
                      {owes && isPay && <button onClick={() => navigate(`/kassir?tab=kirim&mijoz=${encodeURIComponent(g.customer)}`)}>Pul oldim</button>}
                      {adv > 0 && <button onClick={() => payDebtFromAdvance(g.customer)}>Avansidan yopish</button>}
                      {owes && phone && <button onClick={() => openReminder(g)}>Xabar</button>}
                      {g.totalPaid > 0 && <button className="q" onClick={() => setHistoryKey(g.key)}>To'lovlari</button>}
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td>{groupList.length} ta mijoz</td><td className="n" data-l="Qolgan qarzi">{fmt(sumOf(groupList))}</td><td className="n" data-l="Jami olgan">{fmt(groupList.reduce((s, g) => s + g.totalAmount, 0))}</td><td className="n" data-l="To'lagan">{fmt(groupList.reduce((s, g) => s + g.totalPaid, 0))}</td><td colSpan={3} /></tr></tfoot>
          </table>
          <Paginator total={groupList.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}

      {hist && createPortal(
        <div className="sement-root sm-modal" onClick={() => setHistoryKey(null)}>
          <div className="pf pg" onClick={e => e.stopPropagation()} role="dialog" aria-label="To'lovlar">
            <header><b>{hist.customer} to'lovlari</b><button onClick={() => setHistoryKey(null)} aria-label="Yopish">✕</button></header>
            <p>Jami olgan {fmt(hist.totalAmount)}, to'lagan {fmt(hist.totalPaid)}, qolgani {fmt(hist.remaining)} so'm.</p>
            <table className="tb">
              <thead><tr><th>Sana</th><th className="n">Summa</th><th>Qanday</th><th>Kim yozgan</th><th>Izoh</th>{isAdmin && <th />}</tr></thead>
              <tbody>{payments.map((p, i) => (
                <tr key={p.id || i}><td className="h">{p.date || '—'}</td><td className="n" data-l="Summa">{fmt(p.amount)}</td><td data-l="Qanday">{{ naqd: 'Naqd', bank: 'Bank', click: 'Click', avans: 'Avansdan' }[p.channel] || 'Naqd'}</td><td data-l="Kim yozgan">{p.worker || '—'}</td><td data-l="Izoh">{p.note || p._debtNote || '—'}</td>{isAdmin && <td className="a"><div className="rb-b"><button className="q" onClick={() => cancelPayment({ paymentId: p.id })}>Bekor qilish</button></div></td>}</tr>
              ))}</tbody>
            </table>
          </div>
        </div>, document.body)}
      {reminder && <NotifyModal name={reminder.name} phone={reminder.phone} defaultText={reminder.text} onClose={() => setReminder(null)} />}
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
    </div>
  );
}
