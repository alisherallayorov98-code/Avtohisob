// Sana bo'yicha qoldiq: kunni tanlaysiz — o'sha kun oxirida qancha pul bo'lgani chiqadi (hisob: lib/dayWork.js).
import { useMemo, useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import DayPick from '../components/DayPick';
import ExcelExport from '../components/ExcelExport';
import SourceModal from '../components/SourceModal';
import { CHANNELS, balanceOn, flowsOf, moneyOn } from '../lib/dayWork';
import { daysAgoISO, isoToRu, todayISO } from '../lib/dateRange';

const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('ru-RU').replace(/,/g, ' ');
const TAB = { naqd: 'cash', bank: 'bank', click: 'click' };

export default function DayBalance() {
  const data = useData();
  const navigate = useNavigate();
  const [day, setDay] = useState(todayISO());
  const [other, setOther] = useState('');
  const [source, setSource] = useState(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const flows = useMemo(() => flowsOf(data), [data]);
  const b = balanceOn(data, isoToRu(day), flows);
  const o = other ? balanceOn(data, isoToRu(other), flows) : null;
  const { list, keldi, ketdi } = moneyOn(isoToRu(day), flows);
  const label = day === todayISO() ? 'Hozir' : `${isoToRu(day)} kuni oxirida`;

  return (
    <div className="pg">
      <p className="rb-say">{label} <b className={b.jami < 0 ? 'bad' : ''}>{fmt(b.jami)} so'm</b> pul {day === todayISO() ? 'bor' : 'bor edi'}. {list.length === 0 ? "Bu kunda pul kelmagan va ketmagan." : <>Shu kuni {fmt(keldi)} keldi, {fmt(ketdi)} ketdi.</>}</p>
      <DayPick value={day} onChange={setDay} />

      <div className="sh-has ks-b">
        {CHANNELS.map(([k, l]) => <button key={k} onClick={() => navigate(`/gen_info?tab=${TAB[k]}`)}><span>{l}</span><b className={b[k] < 0 ? 'bad' : ''}>{fmt(b[k])}</b></button>)}
      </div>

      {!other ? <p className="pg-t"><button className="rb-n" onClick={() => setOther(day === daysAgoISO(7) ? todayISO() : daysAgoISO(7))}>Boshqa kun bilan solishtirish</button></p> : (
        <section className="pg-f">
          <h2>Boshqa kun bilan solishtirish</h2>
          <DayPick value={other} onChange={setOther} />
          <table className="tb">
            <thead><tr><th /><th className="n">{isoToRu(other)}</th><th className="n">{isoToRu(day)}</th><th className="n">Farqi</th></tr></thead>
            <tbody>{[...CHANNELS, ['jami', 'Hammasi']].map(([k, l]) => { const x = b[k] - o[k]; return (
              <tr key={k}><td className="h">{l}</td><td className="n" data-l={isoToRu(other)}>{fmt(o[k])}</td><td className="n" data-l={isoToRu(day)}>{fmt(b[k])}</td>
                <td className={`n big ${x > 0 ? 'in' : ''}`} data-l="Farqi">{x === 0 ? "o'zgarmagan" : `${fmt(Math.abs(x))} ${x > 0 ? "ko'paygan" : 'kamaygan'}`}</td></tr>
            ); })}</tbody>
          </table>
          <button className="rb-n" onClick={() => setOther('')}>Yopish</button>
        </section>
      )}

      {list.length > 0 && <>
        <h2 className="rt-h">{isoToRu(day)} kuni kelgan va ketgan pul</h2>
        <div className="pg-bar">
          <ExcelExport filename={`Kunlik_pul_${day}`} sheetName="Kunlik pul" title={`${isoToRu(day)}: kelgan va ketgan pul`}
            columns={[
              { header: 'Kimdan / kimga', value: r => r.who }, { header: 'Nima uchun', value: r => r.what }, { header: 'Qayerda', value: r => r.channel },
              { header: "Keldi (so'm)", value: r => Math.max(0, r.amount) }, { header: "Ketdi (so'm)", value: r => Math.max(0, -r.amount) }, { header: 'Izoh', value: r => r.note }, { header: 'Kim yozgan', value: r => r.worker },
            ]} rows={list} />
        </div>
        <table className="tb">
          <thead><tr><th>Kimdan yoki kimga</th><th>Qayerda</th><th className="n">Keldi</th><th className="n">Ketdi</th><th>Izoh</th><th>Kim yozgan</th><th /></tr></thead>
          <tbody>{list.map(r => (
            <tr key={r.key}>
              <td className="h">{r.who || r.what}{r.who && <small>{r.what}</small>}</td>
              <td data-l="Qayerda">{r.channel}</td>
              <td className={`n big ${r.amount >= 0 ? 'in' : 'e'}`} data-l="Keldi">{r.amount >= 0 ? fmt(r.amount) : ''}</td>
              <td className={`n big ${r.amount < 0 ? '' : 'e'}`} data-l="Ketdi">{r.amount < 0 ? fmt(-r.amount) : ''}</td>
              <td className={r.note ? '' : 'e'} data-l="Izoh"><div className="rt-w">{r.note || '—'}</div></td>
              <td data-l="Kim yozgan">{r.worker || '—'}</td>
              <td className="a"><div className="rb-b"><button className="q" onClick={() => setSource(r)}>Qayerdan</button></div></td>
            </tr>
          ))}</tbody>
          <tfoot><tr><td>Jami{list.some(r => r.move) && <small>ko'chirilgan pul qo'shilmagan</small>}</td><td /><td className="n" data-l="Keldi">{fmt(keldi)}</td><td className="n" data-l="Ketdi">{fmt(ketdi)}</td><td colSpan={3} /></tr></tfoot>
        </table>
      </>}
      {source && <SourceModal kind={source.from === 'sold' ? 'sold' : source.kind === 'naqd' ? 'cash' : source.kind} row={source.row} onClose={() => setSource(null)} />}
    </div>
  );
}
