// Naqd, Bank va Click sahifalarining umumiy qismi: qoldiq, hamma kirim-chiqim, boshlang'ich qoldiq.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '../router';
import { canOpen } from '../menu';
import { useData } from '../context/DataContext';
import { parseNum } from '../lib/parseNum';
import { channelFlow, flowIn, flowOut } from '../lib/channelFlow';
import { filterByRange, isoToRu, todayISO } from '../lib/dateRange';
import { useFocusId, useFocusRow } from '../lib/useFocusRow';
import DateRangeFilter from './DateRangeFilter';
import ExcelExport from './ExcelExport';
import MoneyInput from './MoneyInput';
import Modal from './Modal';
import Paginator from './Paginator';
import SourceModal from './SourceModal';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const PAGE = 100;

export const useChannel = (channel) => {
  const d = useData();
  const c = channel === 'naqd'
    ? { rows: d.cashRows, incomeRows: d.incomeRows, expenseRows: d.expenseRows, opening: d.cashOpening, setOpening: d.setCashOpening, balance: d.totalCashBalance, del: { rows: d.deleteCashRow, income: d.deleteIncomeRow, expense: d.deleteExpenseRow } }
    : channel === 'bank' ? { rows: d.bankRows, incomeRows: d.bankIncomeRows, expenseRows: d.bankExpenseRows, opening: d.bankOpening, setOpening: d.setBankOpening, balance: d.totalBankBalance, del: { rows: d.deleteBankRow, income: d.deleteBankIncomeRow, expense: d.deleteBankExpenseRow } }
    : { rows: d.clickRows, incomeRows: d.clickIncomeRows, expenseRows: d.clickExpenseRows, opening: d.clickOpening, setOpening: d.setClickOpening, balance: d.totalClickBalance, del: { rows: d.deleteClickRow, income: d.deleteClickIncomeRow, expense: d.deleteClickExpenseRow } };
  const list = useMemo(() => channelFlow({ ...c, soldRows: d.soldRows, salesRows: d.salesRows, channel }), [d.salesRows, c.rows, c.incomeRows, c.expenseRows, d.soldRows, channel]);
  return { ...c, list };
};

function OpeningModal({ name, opening, onSave, onClose }) {
  const [date, setDate] = useState(opening.date || '');
  const [sum, setSum] = useState(String(opening.amount ?? ''));
  const save = (e) => {
    e.preventDefault();
    // Number() yaroqsiz qiymatga NaN berib, butun sahifadagi summalarni buzardi
    const n = parseNum(sum);
    if (!isFinite(n)) { alert("Summa noto'g'ri yozilgan."); return; }
    if (n < 0 && !window.confirm('Summa minus bilan yozilgan. Shunday saqlansinmi?')) return;
    const d = date.trim();
    if (d && !/^\d{2}\.\d{2}\.\d{4}$/.test(d)) { alert('Sanani 01.12.2026 kabi yozing.'); return; }
    onSave({ date: d, amount: n });
    onClose();
  };
  return (
    <Modal title={`${name}: boshida qancha pul bor edi`} onClose={onClose}>
      <p>Dasturni ishlata boshlagan kuningizda turgan pul. Bir marta yoziladi.</p>
      <form onSubmit={save}>
        <div className="ld-p">
          <label>Summa<MoneyInput value={sum} onChange={e => setSum(e.target.value)} /></label>
          <label>Sana<input value={date} onChange={e => setDate(e.target.value)} placeholder="01.12.2026" /></label>
        </div>
        <div className="pg-go"><button className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}

export default function MoneyChannel({ channel, name, inName, children, actions, readOnly = false }) {
  const navigate = useNavigate();
  const { deleteTransfer, currentUser } = useData();
  const { list, opening, setOpening, balance, del } = useChannel(channel);
  const [side, setSide] = useState('all');
  const [worker, setWorker] = useState('');
  const [search, setSearch] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [editOpen, setEditOpen] = useState(false);
  const [source, setSource] = useState(null);
  const focusId = useFocusId();

  const q = search.trim().toLowerCase();
  const base = filterByRange(list, range).filter(r => (!worker || r.worker === worker) &&
    (!q || `${r.who} ${r.what} ${r.note}`.toLowerCase().includes(q) || String(Math.abs(r.amount)).includes(q.replace(/\s/g, ''))));
  const shown = base.filter(r => side === 'all' || (side === 'in' ? r.amount >= 0 : r.amount < 0));
  const workers = [...new Set(list.map(r => r.worker).filter(Boolean))];
  const today = list.filter(r => r.date === isoToRu(todayISO()));
  useEffect(() => { if (focusId == null) setPage(1); }, [side, worker, search, range.from, range.to]);
  const { rowRef, isFocused } = useFocusRow(shown, PAGE, setPage);
  // Boshlang'ich pulni server faqat rahbardan qabul qiladi
  const isAdmin = currentUser?.role === 'admin';
  const canKassir = canOpen('/kassir', currentUser?.role || '');

  const remove = (r) => {
    if (r.row.transferId) {
      if (window.confirm(`Ko'chirish bekor qilinsinmi?\n\n${fmt(Math.abs(r.amount))} so'm oldingi joyiga qaytadi.`)) deleteTransfer(r.row.transferId);
    } else if (window.confirm(`Shu yozuv o'chirilsinmi?\n\n${[r.date, r.who || r.what, `${fmt(Math.abs(r.amount))} so'm`].join(', ')}\n\nQoldiq ham o'zgaradi.`)) del[r.from](r.id);
  };

  return (
    <div className="pg">
      <p className="rb-say">{name} <b className={balance < 0 ? 'bad' : ''}>{fmt(balance)} so'm</b> pul bor.{today.length > 0 && <> Bugun {fmt(flowIn(today))} keldi, {fmt(flowOut(today))} ketdi.</>}</p>
      <p className="pg-t">Boshida {fmt(opening.amount)} bor edi{opening.date ? ` (${opening.date})` : ''}, keyin {fmt(flowIn(list))} keldi, {fmt(flowOut(list))} ketdi. {isAdmin && <button className="rb-n" onClick={() => setEditOpen(true)}>Boshidagi pulni o'zgartirish</button>}</p>

      <div className="pg-bar">
        {actions}
        {canKassir && <button className="btn q" onClick={() => navigate('/kassir?tab=kirim')}>Pul oldim</button>}
        {canKassir && <button className="btn q" onClick={() => navigate('/kassir?tab=chiqim')}>Pul berdim</button>}
      </div>
      {children}

      <div className="chips">
        {[['all', 'Hammasi', base.length], ['in', 'Kelgan', base.filter(r => r.amount >= 0).length], ['out', 'Ketgan', base.filter(r => r.amount < 0).length]]
          .map(([k, l, n]) => <button key={k} className={side === k ? 'on' : ''} onClick={() => setSide(k)}>{l} <i>{n}</i></button>)}
      </div>
      <div className="pg-bar">
        <input type="search" placeholder="Ism, izoh yoki summa" value={search} onChange={e => setSearch(e.target.value)} />
        {workers.length > 1 && <select aria-label="Kim yozgan" value={worker} onChange={e => setWorker(e.target.value)}><option value="">Hamma xodim</option>{workers.map(w => <option key={w}>{w}</option>)}</select>}
        <ExcelExport filename={`${inName}_kirim_chiqim`} sheetName={inName} title={`${inName}: kirim va chiqim`}
          columns={[
            { header: 'Sana', value: r => r.date || '' },
            { header: 'Kimdan / kimga', value: r => r.who },
            { header: 'Nima uchun', value: r => r.what },
            { header: "Keldi (so'm)", value: r => Math.max(0, r.amount) },
            { header: "Ketdi (so'm)", value: r => Math.max(0, -r.amount) },
            { header: 'Izoh', value: r => r.note },
            { header: 'Kim yozgan', value: r => r.worker },
          ]} rows={shown} />
      </div>
      <DateRangeFilter value={range} onChange={setRange} />

      {shown.length === 0 ? <p className="sh-ok">{list.length === 0 ? `${inName} orqali hali pul yozilmagan. Pulni Kassirda yozing va "${inName}"ni tanlang, shu yerda o'zi chiqadi.` : "Bunday yozuv topilmadi."}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Kimdan yoki kimga</th><th>Sana</th><th className="n">Keldi</th><th className="n">Ketdi</th><th>Izoh</th><th>Kim yozgan</th><th /></tr></thead>
            <tbody>
              {shown.slice((page - 1) * PAGE, page * PAGE).map(r => (
                <tr key={r.key} ref={isFocused(r.id) ? rowRef : null} className={isFocused(r.id) ? 'fc' : ''}>
                  <td className="h">{r.who || r.what}{r.who && <small>{r.what}</small>}</td>
                  <td data-l="Sana">{r.date || '—'}</td>
                  <td className={`n big ${r.amount >= 0 ? 'in' : 'e'}`} data-l="Keldi">{r.amount >= 0 ? fmt(r.amount) : ''}</td>
                  <td className={`n big ${r.amount < 0 ? '' : 'e'}`} data-l="Ketdi">{r.amount < 0 ? fmt(-r.amount) : ''}</td>
                  <td className={r.note ? '' : 'e'} data-l="Izoh"><div className="rt-w">{r.note || '—'}</div></td>
                  <td data-l="Kim yozgan">{r.worker || '—'}</td>
                  <td className="a"><div className="rb-b">
                    {readOnly || r.row.auto || r.from === 'sold' ? <button className="q" onClick={() => setSource(r)}>Qayerdan</button>
                      : <button className="q" onClick={() => remove(r)}>{r.row.transferId ? 'Bekor qilish' : "O'chirish"}</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>{shown.length} ta yozuv</td><td /><td className="n" data-l="Keldi">{fmt(flowIn(shown))}</td><td className="n" data-l="Ketdi">{fmt(flowOut(shown))}</td><td colSpan={3} /></tr></tfoot>
          </table>
          <Paginator total={shown.length} page={page} setPage={setPage} pageSize={PAGE} />
        </>
      )}

      {editOpen && <OpeningModal name={inName} opening={opening} onSave={v => setOpening(p => ({ ...p, ...v }))} onClose={() => setEditOpen(false)} />}
      {source && <SourceModal kind={source.from === 'sold' ? 'sold' : channel === 'naqd' ? 'cash' : channel} row={source.row} onClose={() => setSource(null)} />}
    </div>
  );
}
