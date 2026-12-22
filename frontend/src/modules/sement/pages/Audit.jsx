// Kim nima qildi: server jurnali. Vaqtni server qo'yadi, xodim qaysi sanani yozganidan qat'i nazar.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useData } from '../context/DataContext';
import DateRangeFilter from '../components/DateRangeFilter';
import ExcelExport from '../components/ExcelExport';
import Paginator from '../components/Paginator';
import { changesOf, didOf, filterLog, levelOf, roleOf, textOf, warnOf } from '../lib/auditView';

const fmt = (n) => Math.round(Math.abs(Number(n || 0))).toLocaleString('ru-RU').replace(/,/g, ' ');
const when = (ts) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const PAGE = 100;

export default function Audit() {
  const { currentUser } = useData();
  const isAdmin = currentUser?.role === 'admin';
  const [log, setLog] = useState(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState('');
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);

  const load = useCallback(() => {
    setFailed(false);
    api.getAudit(2000).then(r => setLog(r?.entries || [])).catch(() => setFailed(true));
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);
  const base = filterLog(log, { who, q, from: range.from, to: range.to });
  const count = { critical: filterLog(base, { level: 'critical' }).length, check: filterLog(base, { level: 'check' }).length, all: base.length };
  // Rahbar tanlamagan bo'lsa — qarash kerak bo'lgani, u bo'lmasa hammasi ochiladi
  const level = picked || (count.critical ? 'critical' : count.check ? 'check' : 'all');
  const list = filterLog(base, { level });
  const people = [...new Set((log || []).map(e => e.userName).filter(Boolean))];
  useEffect(() => { setPage(1); }, [level, who, q, range.from, range.to]);

  if (!isAdmin) return <p className="sh-ok">Bu sahifani faqat rahbar ko'ra oladi.</p>;
  if (failed) return <p className="sh-ok">Internet yo'q yoki server javob bermadi. <button className="rb-n" onClick={load}>Qayta urinish</button></p>;
  if (!log) return <p className="sh-ok">Yuklanyapti…</p>;

  const crit = filterLog(log, { level: 'critical' }).length;
  return (
    <div className="pg">
      <p className="rb-say">{log.length === 0 ? "Hali hech kim hech narsa yozmagan." : crit > 0
        ? <><b className="bad">{crit} ta yozuv</b> eski kunga kiritilgan. Xodimdan sababini so'rang.</>
        : "Eski kunga kiritilgan yozuv yo'q. Hammasi o'z kunida yozilgan."}</p>
      {crit > 0 && <p className="pg-t">Eski kunga yozilgan pul yoki tonna bugungi kassada ko'rinmaydi. Ko'pincha bu kech kiritilgan yuk yoki unutilgan xarajat bo'ladi.</p>}

      <div className="chips">
        {[['critical', 'Eski kunga yozilgan'], ['check', 'Qarab chiqing'], ['all', 'Hammasi']].map(([k, l]) => <button key={k} className={level === k ? 'on' : ''} onClick={() => setPicked(k)}>{l} <i>{count[k]}</i></button>)}
      </div>
      <div className="pg-bar">
        <input type="search" placeholder="Xodim, mijoz yoki izoh" value={q} onChange={e => setQ(e.target.value)} />
        {people.length > 1 && <select aria-label="Kim qilgan" value={who} onChange={e => setWho(e.target.value)}><option value="">Hamma xodim</option>{people.map(p => <option key={p}>{p}</option>)}</select>}
        <button className="btn q" onClick={load}>Yangilash</button>
        <ExcelExport filename="Kim_nima_qildi" sheetName="Jurnal" title="Kim nima qildi"
          columns={[
            { header: 'Qachon', value: e => when(e.ts) }, { header: 'Kim', value: e => e.userName || '' }, { header: 'Lavozimi', value: roleOf },
            { header: 'Nima qildi', value: e => `${didOf(e)}: ${e.label || ''}` }, { header: 'Kim / izoh', value: textOf }, { header: "Nima o'zgardi", value: e => changesOf(e).join('; ') },
            { header: 'Yozuv sanasi', value: e => e.recordDate || '' }, { header: "Summa (so'm)", value: e => Number(e.amount || 0) }, { header: 'Nimaga qarash kerak', value: e => warnOf(e).join('; ') },
          ]} rows={list} />
      </div>
      <DateRangeFilter value={range} onChange={setRange} />

      {list.length === 0 ? <p className="sh-ok">Bunday yozuv yo'q.</p> : <>
        <table className="tb au">
          <thead><tr><th>Kim</th><th>Nima qildi</th><th className="n">Summa</th><th>Yozuv sanasi</th><th>Nimaga qarash kerak</th></tr></thead>
          <tbody>{list.slice((page - 1) * PAGE, page * PAGE).map((e, i) => {
            const warn = warnOf(e);
            return (
              <tr key={`${e.ts}-${e.recordId}-${i}`}>
                <td className="h">{e.userName}<small>{when(e.ts)}</small></td>
                <td className="au-w"><b>{didOf(e)}:</b> {e.label}{textOf(e) && `, ${textOf(e)}`}{changesOf(e).map((c, j) => <small key={j}>{c}</small>)}</td>
                <td className={`n big ${e.amount ? '' : 'e'}`} data-l="Summa">{e.amount ? fmt(e.amount) : '—'}</td>
                <td className={e.recordDate ? '' : 'e'} data-l="Yozuv sanasi">{e.recordDate || '—'}</td>
                <td className={`au-w ${warn.length ? '' : 'e'} ${levelOf(e) === 'critical' ? 'bad' : ''}`}>{warn.length ? warn.map((w, j) => <div key={j}>{w}</div>) : '—'}</td>
              </tr>
            );
          })}</tbody>
        </table>
        <Paginator total={list.length} page={page} setPage={setPage} pageSize={PAGE} />
      </>}
    </div>
  );
}
