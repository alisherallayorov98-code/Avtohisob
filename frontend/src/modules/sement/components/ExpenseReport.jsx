// ─────────────────────────────────────────────────────────────────────────────
// XARAJAT HISOBOTI (admin uchun)
//
// "Nimaga qancha xarajat bo'lgan?" — tayyor, filtrlanadigan hisobot.
// Chiqimlar (manba: naqd/bank/click kassa yozuvlari, manfiy summa, avtomatik
// EMAS) mijoz/guruh bo'yicha, uning ichida esa XARAJAT TURI bo'yicha
// guruhlanadi. Masalan:
//     Ishxona xarajatlari .................... 3 200 000
//        · 571 moshin moykasi ................... 450 000
//        · ovqatlanish ......................... 1 800 000
//        · taksi ................................. 950 000
//
// Har bir tur ochilib, alohida yozuvlar (sana, summa, izoh) ko'riladi.
// Sana oralig'i bo'yicha filtr — davr hisoboti uchun.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useMemo } from 'react';
import DateRangeFilter from './DateRangeFilter';
import ExcelExport from './ExcelExport';
import { filterByRange } from '../lib/dateRange';
import { isTransferRow } from '../lib/transferRow';

// Bir tur ostida birdan ko'rsatiladigan yozuv soni (ochib ko'rilganda)
const ROWS_MAX = 100;

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');

const UNGROUPED = 'Kimga berilgani yozilmagan';
const UNTYPED   = 'Turi yozilmagan';

// Transfer (kanallararo o'tkazma) yozuvini chiqimdan ajratamiz — bu haqiqiy
// xarajat emas, pul shunchaki bir kanaldan ikkinchisiga ko'chgan.
const isTransfer = isTransferRow;

export default function ExpenseReport({ cashRows = [], bankRows = [], clickRows = [] }) {
  const [range, setRange]   = useState({ from: '', to: '' });
  const [search, setSearch] = useState('');
  const [openGroup, setOpenGroup] = useState({});   // qaysi guruhlar ochiq
  const [openType,  setOpenType]  = useState({});   // qaysi turlar ochiq

  // Barcha chiqim yozuvlari (kanal belgisi bilan)
  const allExpenses = useMemo(() => {
    const tag = (arr, ch) => (arr || [])
      .filter(r => Number(r.amount) < 0 && !r.auto && !isTransfer(r))
      .map(r => ({ ...r, _ch: ch, _abs: Math.abs(Number(r.amount || 0)) }));
    return [...tag(cashRows, 'naqd'), ...tag(bankRows, 'bank'), ...tag(clickRows, 'click')];
  }, [cashRows, bankRows, clickRows]);

  // Sana oralig'i + qidiruv filtri
  const filtered = useMemo(() => {
    let rows = filterByRange(allExpenses, range);
    const q = search.trim().toLowerCase();
    if (q) {
      rows = rows.filter(r =>
        String(r.customer || '').toLowerCase().includes(q) ||
        String(r.expenseType || '').toLowerCase().includes(q) ||
        String(r.desc || '').toLowerCase().includes(q)
      );
    }
    return rows;
  }, [allExpenses, range, search]);

  // Guruh → tur → yozuvlar
  const groups = useMemo(() => {
    const g = {};
    for (const r of filtered) {
      const gk = String(r.customer || '').trim() || UNGROUPED;
      const tk = String(r.expenseType || '').trim() || UNTYPED;
      (g[gk] ||= { total: 0, types: {} });
      g[gk].total += r._abs;
      (g[gk].types[tk] ||= { total: 0, rows: [] });
      g[gk].types[tk].total += r._abs;
      g[gk].types[tk].rows.push(r);
    }
    // Guruhlarni summasi bo'yicha kamayish tartibida
    return Object.entries(g)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([name, data]) => ({
        name, total: data.total,
        types: Object.entries(data.types)
          .sort((a, b) => b[1].total - a[1].total)
          .map(([tname, td]) => ({ name: tname, total: td.total, rows: td.rows.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)) })),
      }));
  }, [filtered]);

  const grandTotal = filtered.reduce((s, r) => s + r._abs, 0);

  // Excel uchun tekis ro'yxat
  const excelRows = filtered.map(r => ({
    guruh: String(r.customer || '').trim() || UNGROUPED,
    tur:   String(r.expenseType || '').trim() || UNTYPED,
    sana:  r.date,
    summa: r._abs,
    kanal: r._ch,
    izoh:  r.desc || '',
  }));

  const CH_LBL = { naqd: 'Naqd', bank: 'Bank', click: 'Click' };

  return (
    <>
      <p className="rb-say">{range.from || range.to ? 'Shu kunlarda' : 'Hammasi bo\'lib'} <b>{fmt(grandTotal)} so'm</b> xarajat qilingan.</p>
      <p className="pg-t">Bu yerda faqat Kassirda qo'lda yozilgan xarajatlar. Oylik, zavod va haydovchi pullari o'z bo'limida turadi.</p>
      <div className="pg-bar">
        <input type="search" placeholder="Kimga, nimaga yoki izoh" value={search} onChange={e => setSearch(e.target.value)} />
        <ExcelExport
          filename="Xarajatlar_hisoboti"
          sheetName="Xarajatlar"
          title="Xarajatlar hisoboti"
          columns={[
            { header: 'Guruh', value: r => r.guruh },
            { header: 'Xarajat turi', value: r => r.tur },
            { header: 'Sana', value: r => r.sana },
            { header: 'Summa', value: r => r.summa },
            { header: 'Kanal', value: r => r.kanal },
            { header: 'Izoh', value: r => r.izoh },
          ]}
          rows={excelRows}
        />
      </div>
      <DateRangeFilter value={range} onChange={setRange} />

      {groups.length === 0 ? <p className="sh-ok">Xarajat topilmadi.</p> : groups.map(g => {
        const gOpen = openGroup[g.name] !== false; // standart — ochiq
        const pct = grandTotal > 0 ? Math.round((g.total / grandTotal) * 100) : 0;
        return (
          <section key={g.name} className="ks-g">
            <button aria-expanded={gOpen} onClick={() => setOpenGroup(p => ({ ...p, [g.name]: !gOpen }))}>
              <b>{g.name}</b><i>{pct}%</i><b>{fmt(g.total)}</b>
            </button>
            {gOpen && g.types.map(t => {
              const tKey = g.name + '||' + t.name;
              const tOpen = !!openType[tKey];
              return (
                <div key={t.name}>
                  <button aria-expanded={tOpen} onClick={() => setOpenType(p => ({ ...p, [tKey]: !tOpen }))}>
                    <span>{t.name}</span><i>{t.rows.length} ta</i><span>{fmt(t.total)}</span>
                  </button>
                  {/* Uzun davrda yuzlab yozuv bo'ladi — birinchi ROWS_MAX tasi, yig'indi to'liq */}
                  {tOpen && <ul>
                    {t.rows.slice(0, ROWS_MAX).map(r => <li key={`${r._ch}-${r.id}`}><span>{r.date}, {CH_LBL[r._ch]}{r.desc ? `, ${r.desc}` : ''}</span><span>{fmt(r._abs)}</span></li>)}
                    {t.rows.length > ROWS_MAX && <li>Yana {t.rows.length - ROWS_MAX} ta yozuv bor, hammasi Excelda</li>}
                  </ul>}
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
