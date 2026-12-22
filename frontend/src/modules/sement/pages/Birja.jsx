// ─────────────────────────────────────────────────────────────────────────────
// BIRJA — sement birjadan tiket (shartnoma) bilan sotib olingan tonnaning
// hisobi va ZAVOD bilan avtomatik solishtiruvi (akt sverka).
//
// Ish tartibi:
//   1. Birja oborotkasi Excel bo'lib yuklanadi (ustunlar qo'lda moslanadi —
//      har bir birja fayli har xil ko'rinishda bo'ladi).
//   2. Har bir tiket bo'yicha "birjada sotib olindi" va "zavoddan keldi"
//      raqamlari yonma-yon chiqadi ("Olingan tonna"dagi Shartnoma № orqali).
//   3. Ikkala taraf teng bo'lsa — tiket yopiladi.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../context/DataContext';
import { reconcile, ticketKey } from '../lib/birjaRecon';
import { parseNum } from '../lib/parseNum';
import { excelDateToStr } from '../lib/excelDate';
import ExcelExport from '../components/ExcelExport';
import { useFocusRow } from '../lib/useFocusRow';
import Paginator from '../components/Paginator';
import Modal from '../components/Modal';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };

// Ustunlarni avtomatik topish uchun kalit so'zlar (rus/o'zbek/lotin-kirill).
// Topilmasa foydalanuvchi qo'lda tanlaydi — fayl ko'rinishi har xil bo'ladi.
const GUESS = {
  ticket: ['тикет', 'tiket', 'шартнома', 'договор', 'контракт', 'kontrakt', 'shartnoma', 'номер', 'raqam', '№'],
  date:   ['дата', 'sana', 'sana', 'вақт', 'vaqt', 'время'],
  marka:  ['марка', 'marka', 'товар', 'mahsulot', 'наименование'],
  tons:   ['объем', 'обьем', 'тонна', 'tonna', 'кол-во', 'количество', 'miqdor', 'hajm'],
  price:  ['цена', 'narx', 'нарх'],
  summa:  ['сумма', 'summa', 'жами', 'итого'],
};

const guessCol = (headers, kind) => {
  const keys = GUESS[kind];
  for (let i = 0; i < headers.length; i++) {
    const h = String(headers[i] || '').toLowerCase().trim();
    if (!h) continue;
    if (keys.some(k => h.includes(k))) return i;
  }
  return -1;
};

export default function Birja() {
  const {
    birjaRows, birjaClosed, importBirjaRows, deleteBirjaRow, deleteBirjaTicket,
    closeBirjaTicket, reopenBirjaTicket, recvRows,
  } = useData();

  const fileRef = useRef();
  const [sheet, setSheet]   = useState(null); // { headers, rows }
  const [mapCols, setMapCols] = useState({ ticket:-1, date:-1, marka:-1, tons:-1, price:-1, summa:-1 });
  const [search, setSearch] = useState('');
  const [only, setOnly]     = useState('ochiq'); // ochiq | farqli | hammasi | yopilgan
  const [detail, setDetail] = useState(null);    // ochilgan tiket kaliti

  // ── Solishtiruv ────────────────────────────────────────────────────────────
  const { rows, totals } = useMemo(
    () => reconcile(birjaRows, recvRows, birjaClosed),
    [birjaRows, recvRows, birjaClosed]
  );

  const view = rows.filter(r => {
    if (search.trim() && !ticketKey(r.ticket).includes(ticketKey(search))) return false;
    if (only === 'ochiq')    return !r.closed;
    if (only === 'farqli')   return !r.closed && (r.status === 'kam' || r.status === 'ortiq');
    if (only === 'yopilgan') return r.closed;
    return true;
  });
  // Tiketlar yildan yilga to'planadi va hammasi birdan chizilardi. Endi
  // 100 tadan ko'rsatiladi; JAMI qatori esa filtrga tushgan BARCHA tiket
  // bo'yicha hisoblanadi (sahifa bo'yicha emas) — solishtiruv buzilmasin.
  const PAGE_SIZE = 100;
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(view.length / PAGE_SIZE));
  const curPage = Math.min(page, totalPages);      // filtr qisqarsa oxirgi sahifada qolib ketmaslik
  const paged = view.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);
  const { rowRef: focusRef, isFocused } = useFocusRow(view, PAGE_SIZE, setPage);

  // ── Excel o'qish ───────────────────────────────────────────────────────────
  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => alert("Faylni o'qib bo'lmadi.");
    reader.onload = (ev) => {
      let data;
      try {
        const wb = XLSX.read(ev.target.result, { type: 'binary', cellDates: false });
        const ws = wb.Sheets[wb.SheetNames[0]];
        if (!ws) { alert('Faylda varaq topilmadi.'); return; }
        data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      } catch (err) {
        alert(`Excel faylni o'qishda xato:\n${err?.message || err}`);
        return;
      }
      if (!data.length) { alert("Faylda ma'lumot yo'q."); return; }
      // Sarlavha qatorini topamiz: birinchi 5 qator ichidan eng ko'p to'la qator
      let hIdx = 0, best = -1;
      for (let i = 0; i < Math.min(5, data.length); i++) {
        const c = (data[i] || []).filter(x => String(x ?? '').trim() !== '').length;
        if (c > best) { best = c; hIdx = i; }
      }
      const headers = (data[hIdx] || []).map(h => String(h ?? '').trim());
      const body = data.slice(hIdx + 1);
      setSheet({ headers, rows: body });
      setMapCols({
        ticket: guessCol(headers, 'ticket'),
        date:   guessCol(headers, 'date'),
        marka:  guessCol(headers, 'marka'),
        tons:   guessCol(headers, 'tons'),
        price:  guessCol(headers, 'price'),
        summa:  guessCol(headers, 'summa'),
      });
      e.target.value = '';
    };
    reader.readAsBinaryString(file);
  };

  // Moslangan ustunlar bo'yicha qatorlarni yig'ish
  const parsed = useMemo(() => {
    if (!sheet) return [];
    const g = (row, i) => (i >= 0 ? row[i] : '');
    const out = [];
    for (const row of sheet.rows) {
      if (!row || row.every(c => String(c ?? '').trim() === '')) continue;
      const ticket = String(g(row, mapCols.ticket) ?? '').trim();
      const tons   = parseNum(g(row, mapCols.tons));
      if (!ticket && !(tons > 0)) continue;      // butunlay bo'sh/izoh qatori
      out.push({
        ticket,
        date:  excelDateToStr(g(row, mapCols.date)) || String(g(row, mapCols.date) ?? '').trim(),
        marka: String(g(row, mapCols.marka) ?? '').trim(),
        tons,
        price: parseNum(g(row, mapCols.price)),
        summa: parseNum(g(row, mapCols.summa)),
      });
    }
    return out;
  }, [sheet, mapCols]);

  const badRows = parsed.filter(r => !r.ticket || !(r.tons > 0));

  const doImport = () => {
    const good = parsed.filter(r => r.ticket && r.tons > 0);
    if (!good.length) { alert('Import qilinadigan qator topilmadi. Ustunlarni to\'g\'ri moslang.'); return; }
    const res = importBirjaRows(good);
    setSheet(null);
    alert(
      `${res.added} ta qator qo'shildi.` +
      (res.duplicates ? `\n${res.duplicates} ta qator oldin yuklangan, takrorlanmadi.` : '') +
      (badRows.length ? `\n${badRows.length} ta qator o'tkazib yuborildi (tiket yoki tonna yo'q).` : '')
    );
  };

  const goodRows = parsed.length - badRows.length;
  const cnt = (f) => rows.filter(f).length;
  const isDiff = (r) => !r.closed && (r.status === 'kam' || r.status === 'ortiq');
  const CHIPS = [['ochiq', 'Ochiq', cnt(r => !r.closed)], ['farqli', 'Farqi bor', totals.farqli], ['yopilgan', 'Yopilgan', totals.yopilgan], ['hammasi', 'Hammasi', rows.length]];
  const waits = rows.filter(r => !r.closed && r.birja.length > 0 && r.diff < 0).reduce((s, r) => s - r.diff, 0);
  const state = (r) => ({
    teng: "To'g'ri keldi", kam: `Zavod ${fmtT(-r.diff)} tonna kam yubordi`, ortiq: `Zavod ${fmtT(r.diff)} tonna ortiq yubordi`,
    zavod_yoq: 'Yuk hali kelmagan', birja_yoq: "Birja faylida yo'q",
  })[r.status] || r.status;
  const cur = detail && rows.find(r => r.key === detail);
  const pickOnly = (v) => { setOnly(v); setPage(1); };

  return (
    <div className="pg">
      <p className="rb-say">
        {birjaRows.length === 0 ? "Birja fayli hali yuklanmagan." : <>Birjadan <b>{fmtT(totals.birjaTons)} tonna</b> olingan, zavoddan <b>{fmtT(totals.zavodTons)} tonna</b> kelgan.{waits > 0.01 && <> <b className="bad">Yana {fmtT(waits)} tonna kelishi kerak.</b></>}</>}
      </p>

      <div className="pg-bar">
        <button className="btn" onClick={() => fileRef.current.click()}>Birja faylini yuklash</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleFile} style={{ display: 'none' }} />
      </div>

      <div className="chips">{CHIPS.map(([k, l, n]) => <button key={k} className={only === k ? 'on' : ''} onClick={() => pickOnly(k)}>{l} <i>{n}</i></button>)}</div>
      <div className="pg-bar">
        <input type="search" placeholder="Tiket raqami" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
        <ExcelExport
          filename="Birja_solishtiruv"
          sheetName="Birja"
          title="Birja va zavod solishtiruvi"
          columns={[
            { header: 'Tiket / Shartnoma', value: r => r.ticket },
            { header: 'Birjadan (tn)',     value: r => Number(r.birjaTons || 0) },
            { header: 'Zavoddan (tn)',     value: r => Number(r.zavodTons || 0) },
            { header: 'Farq (tn)',         value: r => Number(r.diff || 0) },
            { header: 'Birja summasi',     value: r => Number(r.birjaSumma || 0) },
            { header: 'Holat',             value: state },
            { header: 'Yopilgan',          value: r => (r.closed ? 'ha' : "yo'q") },
          ]}
          rows={view}
        />
      </div>

      {view.length === 0 ? <p className="sh-ok">{rows.length === 0 ? "Birjadan olingan Excel faylni yuklang. Dastur uni zavoddan kelgan yuklar bilan o'zi solishtiradi." : "Bu ro'yxat bo'sh."}</p> : (
        <table className="tb">
          <thead><tr><th>Tiket</th><th className="n">Birjadan, tonna</th><th className="n">Zavoddan, tonna</th><th className="n">Farqi</th><th className="n">Birja summasi</th><th>Holati</th><th /></tr></thead>
          <tbody>
            {paged.map(r => (
              <tr key={r.key} ref={isFocused(r.key) ? focusRef : null} className={isFocused(r.key) ? 'fc' : ''}>
                <td className="h"><button className="rb-n" onClick={() => setDetail(r.key)}>{r.ticket}</button><small>{r.recv.length > 0 ? `${r.recv.length} ta mashina kelgan` : 'mashina kelmagan'}{r.pendingTons > 0 && `, ${fmtT(r.pendingTons)} tonnasi tekshirilmagan`}</small></td>
                <td className="n" data-l="Birjadan, tonna">{fmtT(r.birjaTons)}</td>
                <td className="n" data-l="Zavoddan, tonna">{fmtT(r.zavodTons)}</td>
                <td className={`n big ${isDiff(r) ? 'bad' : ''}`} data-l="Farqi">{Math.abs(r.diff) < 0.01 ? "yo'q" : `${r.diff > 0 ? '+' : ''}${fmtT(r.diff)}`}</td>
                <td className={`n ${r.birjaSumma ? '' : 'e'}`} data-l="Birja summasi">{r.birjaSumma ? fmt(r.birjaSumma) : '—'}</td>
                <td data-l="Holati"><div className="rt-w">{r.closed ? <span className="ok">Yopilgan</span> : <span className={isDiff(r) ? 'bad' : ''}>{state(r)}</span>}</div></td>
                <td className="a"><div className="rb-b">
                  <button onClick={() => setDetail(r.key)}>Ko'rish</button>
                  {r.closed ? <button className="q" onClick={() => reopenBirjaTicket(r.ticket)}>Qayta ochish</button>
                    : r.canClose && <button onClick={() => { if (window.confirm(`${r.ticket} tiketi yopilsinmi?\n\nBirjadan ${fmtT(r.birjaTons)} tonna, zavoddan ${fmtT(r.zavodTons)} tonna. Farqi yo'q.`)) closeBirjaTicket(r.ticket); }}>Yopish</button>}
                </div></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>{view.length} ta tiket</td><td className="n" data-l="Birjadan, tonna">{fmtT(view.reduce((s, r) => s + r.birjaTons, 0))}</td><td className="n" data-l="Zavoddan, tonna">{fmtT(view.reduce((s, r) => s + r.zavodTons, 0))}</td><td className="n" data-l="Farqi">{fmtT(view.reduce((s, r) => s + r.diff, 0))}</td><td className="n" data-l="Birja summasi">{fmt(view.reduce((s, r) => s + r.birjaSumma, 0))}</td><td colSpan={2} /></tr></tfoot>
        </table>
      )}
      <Paginator total={view.length} page={curPage} setPage={setPage} pageSize={PAGE_SIZE} />

      {/* Fayl: ustunlarni moslash va ko'rish */}
      {sheet && (
        <Modal title="Birja fayli" wide="xl" onClose={() => setSheet(null)}>
          <p>Dastur ustunlarni o'zi topdi. Pastdagi ro'yxatda tiket va tonna to'g'ri turganini ko'ring, xato bo'lsa boshqa ustunni tanlang.</p>
          <div className="ld-p">
            {[['ticket', 'Tiket raqami'], ['tons', 'Tonna'], ['date', 'Sana'], ['marka', 'Marka'], ['price', 'Narx'], ['summa', 'Summa']].map(([k, label]) => (
              <label key={k}>{label}
                <select value={mapCols[k]} onChange={e => setMapCols({ ...mapCols, [k]: Number(e.target.value) })}>
                  <option value={-1}>Yo'q</option>
                  {sheet.headers.map((h, i) => <option key={i} value={i}>{h || `${i + 1}-ustun`}</option>)}
                </select>
              </label>
            ))}
          </div>
          {(mapCols.ticket < 0 || mapCols.tons < 0) && <p className="bad">Tiket raqami va tonna qaysi ustunda ekanini tanlang.</p>}
          {badRows.length > 0 && goodRows > 0 && <p className="bad">{badRows.length} ta qatorda tiket raqami yoki tonna yo'q, ular qo'shilmaydi.</p>}
          <div className="pg-go">
            {goodRows > 0 && <button className="btn" onClick={doImport}>{goodRows} ta qatorni qo'shish</button>}
            <button className="btn q" onClick={() => setSheet(null)}>Bekor qilish</button>
          </div>
          {parsed.length > 0 && <table className="tb">
            <thead><tr><th>Tiket</th><th>Sana</th><th>Marka</th><th className="n">Tonna</th><th className="n">Narx</th><th className="n">Summa</th></tr></thead>
            <tbody>{parsed.slice(0, 60).map((r, i) => (
              <tr key={i}><td className={`h ${r.ticket ? '' : 'bad'}`}>{r.ticket || "Raqami yo'q"}</td><td data-l="Sana">{r.date || '—'}</td><td data-l="Marka">{r.marka || '—'}</td><td className={`n ${r.tons > 0 ? '' : 'bad'}`} data-l="Tonna">{fmtT(r.tons)}</td><td className="n" data-l="Narx">{r.price ? fmt(r.price) : '—'}</td><td className="n" data-l="Summa">{r.summa ? fmt(r.summa) : '—'}</td></tr>
            ))}</tbody>
          </table>}
          {parsed.length > 60 && <p>Yana {parsed.length - 60} ta qator bor.</p>}
        </Modal>
      )}

      {cur && (
        <Modal title={`${cur.ticket} tiketi`} wide onClose={() => setDetail(null)}>
          <p className={isDiff(cur) ? 'bad' : ''}>{state(cur)}.</p>
          <h2 className="rt-h">Birjadan olingan, {fmtT(cur.birjaTons)} tonna</h2>
          {cur.birja.length === 0 ? <p>Birja faylida bu tiket yo'q.</p> : (
            <table className="tb">
              <thead><tr><th>Sana</th><th>Marka</th><th className="n">Tonna</th><th className="n">Summa</th><th /></tr></thead>
              <tbody>{cur.birja.map(b => (
                <tr key={b.id}><td className="h">{b.date || '—'}</td><td data-l="Marka">{b.marka || '—'}</td><td className="n big" data-l="Tonna">{fmtT(b.tons)}</td><td className="n" data-l="Summa">{fmt(b.summa || b.tons * b.price)}</td>
                  <td className="a"><div className="rb-b"><button className="q" onClick={() => { if (window.confirm("Birjaning shu qatori o'chirilsinmi?")) deleteBirjaRow(b.id); }}>O'chirish</button></div></td></tr>
              ))}</tbody>
            </table>
          )}
          <h2 className="rt-h">Zavoddan kelgan, {fmtT(cur.zavodTons)} tonna</h2>
          {cur.recv.length === 0 ? <p>Yuk kelmagan. Yuk kelgan bo'lsa, "Olingan tonna"da shu yukka tiket raqamini yozing.</p> : (
            <table className="tb">
              <thead><tr><th>Mashina</th><th>Sana</th><th>Marka</th><th className="n">Tonna</th></tr></thead>
              <tbody>{cur.recv.map(x => <tr key={x.id}><td className="h">{x.vehicleNo || 'Raqamsiz'}{x.pending && <small className="bad">tekshirilmagan</small>}</td><td data-l="Sana">{x.date || '—'}</td><td data-l="Marka">{x.brand || x.cementType || '—'}</td><td className="n big" data-l="Tonna">{fmtT(x.tons)}</td></tr>)}</tbody>
            </table>
          )}
          {cur.birja.length > 1 && <div className="pg-go rt-g"><button className="btn q bad" onClick={() => { if (window.confirm(`${cur.ticket} tiketining birjadagi HAMMA qatori o'chirilsinmi?\n\nZavoddan kelgan yuklarga tegilmaydi.`)) { deleteBirjaTicket(cur.key); setDetail(null); } }}>Birja qatorlarini o'chirish</button></div>}
        </Modal>
      )}
    </div>
  );
}
