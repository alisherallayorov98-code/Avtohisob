// Ombor sanash: omborchi haqiqatda bor sementni yozadi, dastur farqini va ehtimoliy sababini aytadi.
// Dasturdagi raqam sanashdan OLDIN ko'rsatilmaydi: aks holda sanamasdan ko'chirib yozib qo'yiladi.
// Qoldiqni faqat rahbar to'g'rilaydi. Hisob lib/stockCount.js da.
import { useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { canOpen } from '../menu';
import { parseNum } from '../lib/parseNum';
import { diffNow, isExact, kgPlace, lastCounts, openCounts, reasonOf, whPlace } from '../lib/stockCount';
import ExcelExport from '../components/ExcelExport';
import Paginator from '../components/Paginator';

const fmt = (n) => (Math.round(Number(n || 0) * 1000) / 1000).toLocaleString('ru-RU');
const time = (ts) => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const UNITS = [['t', 'Tonna', 1], ['qop', 'Qop (50 kg)', 0.05], ['kg', 'Kilo', 0.001]];
const PAGE = 20;
const said = (d) => (isExact(d) ? "to'g'ri chiqdi" : `${fmt(Math.abs(d))} tonna ${d < 0 ? 'kam' : 'ortiq'} chiqdi`);

export default function StockCount() {
  const d = useData();
  const navigate = useNavigate();
  const { countRows, warehouses, cementTypes, skladRows, addCountRow, fixCountRow, deleteCountRow, whOf, currentUser } = d;
  const role = currentUser?.role || '', isAdmin = role === 'admin';
  const places = [
    ...warehouses.map(w => [whPlace(w.id), w.name]),
    ...cementTypes.filter(t => skladRows.some(r => r.cementType === t)).map(t => [kgPlace(t), `Kilolab: ${t}`]),
  ];
  const [sel, setSel] = useState('');
  const place = places.find(p => p[0] === sel) || places[0];
  const [unit, setUnit] = useState('t');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [doneId, setDoneId] = useState(null);
  const [page, setPage] = useState(1);

  const last = lastCounts(countRows);
  const rows = [...countRows].sort((a, b) => b.createdAt - a.createdAt).map(row => ({ row, diff: diffNow(row, d, whOf), isLast: last.get(row.place)?.id === row.id }));
  const open = openCounts(d, whOf);
  const done = rows.find(x => x.row.id === doneId);
  const at = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE)));
  const typed = String(qty).trim() !== '', tons = parseNum(qty) * UNITS.find(u => u[0] === unit)[2];

  const save = (e) => {
    e.preventDefault();
    if (!typed || !(tons >= 0)) { setErr("Sanaganingizni raqam bilan yozing. Sement qolmagan bo'lsa, 0 yozing."); return; }
    const row = addCountRow({ place: place[0], name: place[1], actual: tons, note: note.trim() });
    if (!row) { setErr("Saqlanmadi, qaytadan urinib ko'ring."); return; }
    setErr(''); setQty(''); setNote(''); setDoneId(row.id); setPage(1);
  };
  const fix = ({ row, diff, total }) => {
    if (window.confirm(`${row.name}: dasturdagi qoldiq ${fmt(Math.abs(diff))} tonnaga ${diff < 0 ? 'kamayadi' : "ko'payadi"}.\n\nAvval sababini qidirdingizmi? To'g'rilasangiz, bu farq yopiladi.`)) fixCountRow(row.id, isExact(total) ? null : total);
  };
  const unfix = ({ row }) => { if (window.confirm(`${row.name}: to'g'rilash bekor qilinsinmi? Qoldiq avvalgi holiga qaytadi.`)) fixCountRow(row.id, null); };
  const drop = ({ row }) => { if (window.confirm(`${row.date} kungi sanash o'chirilsinmi? (${row.name}, ${fmt(row.actual)} tonna)`)) deleteCountRow(row.id); };

  const card = (x) => {
    const why = x.redo ? { text: "Qoldiq to'g'rilangandan keyin eski kunga yozuv kiritilgan. Endi qoldiqni qayta to'g'rilash kerak." } : reasonOf(x.row, x.diff, d, whOf);
    return (
      <div className="rt-s" key={x.row.id}>
        <p className={`ks-s ${x.diff < 0 && !isExact(x.diff) ? 'q' : ''}`}><b>{x.row.name}: {said(x.diff)}.</b> Dasturda {fmt(x.row.actual - x.diff)} tonna, sanaganda {fmt(x.row.actual)} tonna. {x.row.date}, {x.row.worker || 'xodim'}.</p>
        {why && <p>{why.text}</p>}
        {!isExact(x.diff) && <div className="pg-go ks-e">
          {why?.to && canOpen(why.to, role) && <button className="btn" onClick={() => navigate(why.to)}>{why.btn}</button>}
          {isAdmin ? <button className="btn q" onClick={() => fix(x)}>{x.redo ? "Qayta to'g'rilash" : "Qoldiqni to'g'rilash"}</button> : <span>Rahbar ham bu farqni ko'radi.</span>}
        </div>}
      </div>
    );
  };

  return (
    <div className="pg">
      <p className="rb-say">{!rows.length ? <>Ombor <b>hali sanalmagan</b>.</> : open.length ? <>Oxirgi sanashda <b className={open.some(x => x.diff < 0) ? 'bad' : ''}>{open.map(x => `${x.row.name}: ${fmt(Math.abs(x.diff))} tonna ${x.diff < 0 ? 'kam' : 'ortiq'}`).join(', ')}</b>.</> : <>Oxirgi sanash <b>{rows[0].row.date}</b> kuni bo'lgan. {rows[0].row.fixTons != null ? "Farq to'g'rilangan." : "Farq yo'q."}</>}</p>

      <form className="pg-f" onSubmit={save}>
        <h2>Omborni sanadim</h2>
        {places.length > 1 && <div className="chips">{places.map(([k, l]) => <button type="button" key={k} className={k === place[0] ? 'on' : ''} onClick={() => setSel(k)}>{l}</button>)}</div>}
        <div className="chips">{UNITS.map(([k, l]) => <button type="button" key={k} className={k === unit ? 'on' : ''} onClick={() => setUnit(k)}>{l}</button>)}</div>
        <div className="ld-p">
          <label>{unit === 'qop' ? 'Necha qop bor' : unit === 'kg' ? 'Necha kilo bor' : 'Necha tonna bor'}<input value={qty} inputMode="decimal" onChange={e => { setQty(e.target.value); setErr(''); }} placeholder="Sanab yozing" /></label>
          <label className="c">Izoh<input value={note} onChange={e => setNote(e.target.value)} placeholder="yozmasa ham bo'ladi" /></label>
        </div>
        {typed && tons > 0 && unit !== 't' && <p className="pg-t">Bu {fmt(tons)} tonna.</p>}
        {err && <p className="ks-s q">{err}</p>}
        <div className="pg-go ks-e"><button className="btn">Saqlash</button><span>Dasturdagi qoldiqqa qaramang, ombordagini sanang.</span></div>
      </form>

      {done && isExact(done.diff) && <p className="ks-s ks-e"><b>{done.row.name}: to'g'ri chiqdi.</b> Dasturda ham, omborda ham {fmt(done.row.actual)} tonna.</p>}
      {open.length > 0 && <><h2 className="rt-h">Hal qilinmagan farq</h2>{open.map(card)}</>}

      {rows.length > 0 && <>
        <h2 className="rt-h">Oldingi sanashlar</h2>
        <div className="pg-bar"><ExcelExport filename="Ombor_sanash" sheetName="Sanash" title="Ombor sanash"
          columns={[['Sana', 'date'], ['Ombor', 'name'], ['Dasturda, tonna', 'book'], ['Sanalgani, tonna', 'actual'], ['Farq, tonna', 'diff'], ["To'g'rilangan, tonna", 'fix'], ['Kim sanadi', 'worker'], ['Izoh', 'note']].map(([header, key]) => ({ header, key }))}
          rows={rows.map(({ row, diff }) => ({ ...row, book: Math.round((row.actual - diff) * 1000) / 1000, diff, fix: row.fixTons ?? '' }))} /></div>
        <table className="tb">
          <thead><tr><th>Sana</th><th>Ombor</th><th className="n">Dasturda</th><th className="n">Sanalgani</th><th className="n">Farq, tonna</th><th>Kim sanadi</th><th /></tr></thead>
          <tbody>{rows.slice((at - 1) * PAGE, at * PAGE).map(x => { const { row, diff } = x, fixed = row.fixTons != null; return (
            <tr key={row.id}>
              <td className="h">{row.date}<small>{time(row.createdAt)}</small></td>
              <td data-l="Ombor">{row.name}</td>
              <td className="n" data-l="Dasturda">{fmt(row.actual - diff)}</td>
              <td className="n" data-l="Sanalgani">{fmt(row.actual)}</td>
              <td className={`n big ${isExact(diff) ? '' : diff < 0 ? 'bad' : 'in'}`} data-l="Farq, tonna">{isExact(diff) ? "To'g'ri" : `${diff < 0 ? '−' : '+'}${fmt(Math.abs(diff))}`}{fixed && <small>{isExact(diff - row.fixTons) ? "to'g'rilandi" : `to'g'rilandi ${row.fixTons < 0 ? '−' : '+'}${fmt(Math.abs(row.fixTons))}`}</small>}</td>
              <td data-l="Kim sanadi">{row.worker || '—'}{row.note && <small>{row.note}</small>}</td>
              <td className={`a ${isAdmin && x.isLast ? '' : 'e'}`}>{isAdmin && x.isLast && <div className="rb-b">
                {fixed ? <button className="q" onClick={() => unfix(x)}>To'g'rilashni bekor qilish</button> : <button className="q" onClick={() => drop(x)}>O'chirish</button>}
              </div>}</td>
            </tr>
          ); })}</tbody>
        </table>
        <Paginator total={rows.length} page={at} setPage={setPage} pageSize={PAGE} />
      </>}
    </div>
  );
}
