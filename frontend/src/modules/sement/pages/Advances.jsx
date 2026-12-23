import { useState, useEffect } from 'react';
import { useNavigate } from '../router';
import { canOpen } from '../menu';
import { useData } from '../context/DataContext';
import ExcelExport from '../components/ExcelExport';
import Paginator from '../components/Paginator';
import CustomerCard from '../components/CustomerCard';
import DateRangeFilter from '../components/DateRangeFilter';
import Modal from '../components/Modal';
import { filterByRange } from '../lib/dateRange';
import { nameKey } from '../lib/customerRef';
import { useFocusRow, useFocusId } from '../lib/useFocusRow';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };

const leftOf = (r) => Math.max(0, Number(r.amount) - Number(r.used));
const statusOf = (r) => leftOf(r) <= 0 ? 'full' : Number(r.used) > 0 ? 'partial' : 'none';
const STATUS = { none: 'Hali ishlatilmagan', partial: 'Bir qismi ishlatilgan', full: 'Tugagan' };

// Avans qabul qilish — Kassirda, sarflash — sotuvda "Avansidan" to'lov turi. Pul ikki joydan kirsa hisobni
// kuzatib bo'lmaydi, shuning uchun bu yerda qo'shish yo'q. Rahbar adashib yozilgan (hali ishlatilmagan) avansni bekor qila oladi.
export default function Advances() {
  const navigate = useNavigate();
  const { advanceRows, totalAdvances, salesRows, soldRows, skladRows, currentUser, deleteAdvanceRow } = useData();
  const focusId = useFocusId();

  const [search, setSearch]   = useState('');
  const [range,  setRange]    = useState({ from: '', to: '' });
  const [filter, setFilter]   = useState(focusId == null ? 'left' : 'all');
  const [page, setPage]       = useState(1);
  const [history, setHistory] = useState(null);
  const [card, setCard]       = useState(null);
  const PAGE_SIZE = 100;

  // Avans sarfi qaysi sotuvdan kelgan — uchala sotuv turida ham qidiramiz
  const srcOf = (id) => {
    if (id == null) return '—';
    const s = (salesRows || []).find(r => r.id === id) || (soldRows || []).find(r => r.id === id);
    if (s) return `${fmtT(s.tons)} tonna, ${fmt(s.pricePerTon)} so'mdan`;
    const k = (skladRows || []).find(r => r.id === id);
    return k ? `${fmt(Math.abs(Number(k.kg || 0)))} kg` : "Sotuvi o'chirilgan";
  };

  const has = (r, f) => f === 'all' || (f === 'left' ? leftOf(r) > 0 : statusOf(r) === f);
  const searchKey = nameKey(search);
  const base = filterByRange(advanceRows, range).filter(r => !searchKey || nameKey(r.customer).includes(searchKey));
  const filtered = base.filter(r => has(r, filter)).slice().reverse();
  const FILTERS = [['left', 'Puli bor'], ['none', STATUS.none], ['partial', STATUS.partial], ['full', STATUS.full], ['all', 'Hammasi']]
    .map(([k, l]) => [k, l, base.filter(r => has(r, k)).length]).filter(([k, , n]) => n > 0 || k === 'left' || k === 'all' || k === filter);

  useEffect(() => { setPage(1); }, [search, filter, range.from, range.to]);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const { rowRef: focusRef, isFocused } = useFocusRow(filtered, PAGE_SIZE, setPage);

  const sum = (f) => filtered.reduce((s, r) => s + f(r), 0);
  const people = new Set(advanceRows.filter(r => leftOf(r) > 0).map(r => r.customerId ?? nameKey(r.customer))).size;
  const hist = history != null && advanceRows.find(r => r.id === history);

  return (
    <div className="pg">
      <p className="rb-say">{totalAdvances > 0 ? <><b>{people} ta mijozning {fmt(totalAdvances)} so'm</b> puli bizda turibdi.</> : "Hech kimning puli bizda turgani yo'q."}</p>
      <p className="pg-t">Mijoz oldindan pul bersa, Kassirda "Pul oldim" deb yozing. Yuk sotganda to'lovni "Avansidan" qilsangiz, puldan o'zi yechiladi.</p>

      <div className="chips">
        {FILTERS.map(([k, l, n]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l} <i>{n}</i></button>)}
      </div>
      <div className="pg-bar">
        <input type="search" placeholder="Mijoz ismi" value={search} onChange={e => setSearch(e.target.value)} />
        <ExcelExport
          filename="Avanslar"
          sheetName="Avanslar"
          title="Avanslar hisoboti"
          columns={[
            { header: 'Sana', value: r => r.date },
            { header: 'Mijoz', value: r => r.customer },
            { header: 'Avans summasi', value: r => Number(r.amount || 0) },
            { header: 'Ishlatildi', value: r => Number(r.used || 0) },
            { header: 'Qolgan avans', value: leftOf },
            { header: 'Holat', value: r => STATUS[statusOf(r)] },
            { header: 'Izoh', value: r => r.note || '' },
          ]}
          rows={filtered}
        />
        {canOpen('/kassir', currentUser?.role || '') && <button className="btn q" onClick={() => navigate('/kassir?tab=kirim')}>Pul oldim</button>}
      </div>
      <DateRangeFilter value={range} onChange={setRange} label="Pul bergan kuni" />

      {filtered.length === 0 ? <p className="sh-ok">{search ? 'Bunday mijoz topilmadi.' : "Bu ro'yxat bo'sh."}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Mijoz</th><th>Sana</th><th className="n">Bergan puli</th><th className="n">Ishlatilgan</th><th className="n">Qolgani</th><th>Izoh</th><th /></tr></thead>
            <tbody>
              {paged.map(r => (
                <tr key={r.id} ref={isFocused(r.id) ? focusRef : null} className={isFocused(r.id) ? 'fc' : ''}>
                  <td className="h"><button className="rb-n" onClick={() => setCard(r.customer)}>{r.customer}</button></td>
                  <td data-l="Sana">{r.date}</td>
                  <td className="n" data-l="Bergan puli">{fmt(r.amount)}</td>
                  <td className={`n ${Number(r.used) > 0 ? '' : 'e'}`} data-l="Ishlatilgan">{Number(r.used) > 0 ? fmt(r.used) : '—'}</td>
                  <td className="n big" data-l="Qolgani">{leftOf(r) > 0 ? fmt(leftOf(r)) : <span className="ok">Tugagan</span>}</td>
                  <td className={r.note ? '' : 'e'} data-l="Izoh"><div className="rt-w">{r.note || '—'}</div></td>
                  <td className="a"><div className="rb-b">{(r.usages || []).length > 0 && <button onClick={() => setHistory(r.id)}>Nimaga ketgan</button>}{currentUser?.role === 'admin' && !(Number(r.used) > 0) && <button className="q" onClick={() => deleteAdvanceRow(r.id)}>Bekor qilish</button>}</div></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>{filtered.length} ta yozuv</td><td /><td className="n" data-l="Bergan puli">{fmt(sum(r => Number(r.amount)))}</td><td className="n" data-l="Ishlatilgan">{fmt(sum(r => Number(r.used)))}</td><td className="n" data-l="Qolgani">{fmt(sum(leftOf))}</td><td colSpan={2} /></tr></tfoot>
          </table>
          <Paginator total={filtered.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}

      {hist && (
        <Modal title={`${hist.customer} avansi nimaga ketgan`} wide onClose={() => setHistory(null)}>
          <p>{hist.date} kuni {fmt(hist.amount)} so'm bergan. {fmt(hist.used)} ishlatilgan, {fmt(leftOf(hist))} qolgan.</p>
          <table className="tb">
            <thead><tr><th>Qaysi sotuvga</th><th>Sana</th><th className="n">Summa</th><th>Kim yozgan</th><th>Izoh</th></tr></thead>
            <tbody>{(hist.usages || []).map(u => (
              <tr key={u.id}><td className="h">{srcOf(u.saleId)}</td><td data-l="Sana">{u.date}</td><td className="n big" data-l="Summa">{fmt(u.amount)}</td><td data-l="Kim yozgan">{u.worker || '—'}</td><td className={u.note ? '' : 'e'} data-l="Izoh">{u.note || '—'}</td></tr>
            ))}</tbody>
          </table>
        </Modal>
      )}
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
    </div>
  );
}
