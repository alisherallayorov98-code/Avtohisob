// Kunlik ish: tanlangan kuni dasturga nima yozilgan — sotuv, zavod yuki, pul (hisob: lib/dayWork.js).
import { useMemo, useState, useEffect } from 'react';
import { useData } from '../context/DataContext';
import ExcelExport from '../components/ExcelExport';
import Paginator from '../components/Paginator';
import DayPick from '../components/DayPick';
import { flowsOf, workLog } from '../lib/dayWork';
import { isoToRu, todayISO } from '../lib/dateRange';

const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => (Math.round(Number(n || 0) * 1000) / 1000).toLocaleString('ru-RU');
const hm = (ts) => (ts ? new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '');
const PAGE = 100;
const KINDS = [['all', 'Hammasi'], ['sale', 'Sotildi'], ['recv', 'Zavoddan keldi'], ['in', 'Pul oldik'], ['out', 'Pul berdik']];

export default function DailyWork() {
  const data = useData();
  const [day, setDay] = useState(todayISO());
  const [kind, setKind] = useState('all');
  const [worker, setWorker] = useState('');
  const [page, setPage] = useState(1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const log = useMemo(() => workLog(data, flowsOf(data)), [data]);
  const ofDay = log.filter(r => r.date === isoToRu(day));
  const base = ofDay.filter(r => !worker || r.worker === worker);
  const shown = base.filter(r => kind === 'all' || r.kind === kind);
  const workers = [...new Set(ofDay.map(r => r.worker).filter(Boolean))];
  const sum = (k, f) => base.filter(r => r.kind === k).reduce((s, r) => s + f(r), 0);
  const [sold, got, inn, out] = [sum('sale', r => r.tons), sum('recv', r => r.tons), sum('in', r => r.sum), sum('out', r => r.sum)];
  useEffect(() => { setPage(1); }, [day, kind, worker]);
  const label = day === todayISO() ? 'Bugun' : `${isoToRu(day)} kuni`;

  return (
    <>
      <p className="rb-say">{base.length === 0 ? `${label} dasturga hech narsa yozilmagan.`
        : <>{label} {sold > 0 ? <><b>{fmtT(sold)} tonna</b> sotildi</> : 'sotuv yozilmagan'}, {got > 0 ? <>zavoddan <b>{fmtT(got)} tonna</b> keldi</> : 'zavoddan yuk kelmagan'}.</>}</p>
      {(inn > 0 || out > 0) && <p className="pg-t">Sotuvdan tashqari {fmt(inn)} so'm pul oldik, {fmt(out)} so'm pul berdik.</p>}
      <DayPick value={day} onChange={d => { setDay(d); setWorker(''); }} />
      <div className="chips">{KINDS.map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l} <i>{k === 'all' ? base.length : base.filter(r => r.kind === k).length}</i></button>)}</div>
      <div className="pg-bar">
        {workers.length > 0 && <select aria-label="Kim yozgan" value={worker} onChange={e => setWorker(e.target.value)}><option value="">Hamma xodim</option>{workers.map(w => <option key={w}>{w}</option>)}</select>}
        <ExcelExport filename={`Kunlik_ish_${day}`} sheetName="Kunlik ish" title={`${isoToRu(day)}: kunlik ish`}
          columns={[
            { header: 'Vaqt', value: r => hm(r.at) }, { header: 'Nima', value: r => r.what }, { header: 'Kim / nima uchun', value: r => r.who },
            { header: 'Tonna', value: r => r.tons || '' }, { header: "Summa (so'm)", value: r => r.sum }, { header: "To'lov", value: r => r.pay }, { header: 'Kim yozgan', value: r => r.worker },
          ]} rows={shown} />
      </div>
      {shown.length === 0 ? <p className="sh-ok">{ofDay.length === 0 ? "Bu kunda yozuv yo'q. Tepadan boshqa kunni tanlang." : 'Bunday yozuv topilmadi.'}</p> : <>
        <table className="tb">
          <thead><tr><th>Nima qilindi</th><th>Vaqt</th><th className="n">Tonna</th><th className="n">Summa</th><th>To'lov</th><th>Kim yozgan</th></tr></thead>
          <tbody>{shown.slice((page - 1) * PAGE, page * PAGE).map(r => (
            <tr key={r.key}>
              <td className="h">{r.who || r.what}{r.who && <small>{r.what}</small>}</td>
              <td data-l="Vaqt">{hm(r.at) || '—'}</td>
              <td className={`n ${r.tons ? '' : 'e'}`} data-l="Tonna">{r.tons ? fmtT(r.tons) : ''}</td>
              <td className={`n big ${r.kind === 'in' ? 'in' : ''}`} data-l="Summa">{r.kind === 'out' ? '−' : ''}{fmt(r.sum)}</td>
              <td className={r.pay ? '' : 'e'} data-l="To'lov">{r.pay || '—'}</td>
              <td data-l="Kim yozgan">{r.worker || '—'}</td>
            </tr>
          ))}</tbody>
        </table>
        <Paginator total={shown.length} page={page} setPage={setPage} pageSize={PAGE} />
      </>}
    </>
  );
}
