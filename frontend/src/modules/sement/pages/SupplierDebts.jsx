import { useState, useEffect, useRef } from 'react';
import { useData } from '../context/DataContext';
import { parseNum } from '../lib/parseNum';
import MoneyInput from '../components/MoneyInput';
import SupplierSelect from '../components/SupplierSelect';
import { sameName } from '../lib/customerRef';
import ExcelExport from '../components/ExcelExport';
import DateRangeFilter from '../components/DateRangeFilter';
import { filterByRange } from '../lib/dateRange';
import Paginator from '../components/Paginator';
import Modal from '../components/Modal';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const CH = [['naqd', 'Naqd'], ['bank', 'Bank'], ['click', 'Click']];
const chName = (v) => (CH.find(([k]) => k === v) || [])[1] || v || '—';

export default function SupplierDebts() {
  const {
    supplierList, supplierReceivedOf, supplierPaidOf, supplierDebtOf,
    totalSupplierDebt,
    supplierPayments, paySupplier, deleteSupplierPayment,
    totalCashBalance, totalBankBalance, totalClickBalance,
  } = useData();

  const [pay, setPay] = useState({ supplier: '', amount: '', channel: 'naqd', note: '' });
  const [search, setSearch] = useState('');
  const [history, setHistory] = useState(null); // qaysi yetkazib beruvchi to'lov tarixi
  const [range, setRange] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 100;

  const debtOf = (name) => supplierDebtOf(name);

  const handlePay = (e) => {
    e.preventDefault();
    if (!pay.supplier || !pay.amount) return;
    const amt = parseNum(pay.amount);
    if (!(amt > 0)) { alert("To'lov summasi 0 dan katta bo'lishi kerak."); return; }
    // Ortiqcha to'lov ogohlantirishini paySupplier o'zi beradi — bu yerda
    // takrorlansa xodimdan bitta amal uchun ikki marta tasdiq so'ralardi.
    // Bu yerda esa KASSA QOLDIG'I tekshiriladi (ilgari umuman yo'q edi:
    // kassada 2 mln turganda zavodga 20 mln "to'lash" mumkin edi va qoldiq
    // jimgina manfiyga tushardi).
    const have = { naqd: totalCashBalance, bank: totalBankBalance, click: totalClickBalance }[pay.channel] || 0;
    if (amt > Number(have) + 0.001 && !window.confirm(
      `Diqqat: ${chName(pay.channel)} qoldig'idan ko'p to'lov.\n\n` +
      `Qoldiq: ${fmt(have)} so'm\nTo'lov: ${fmt(amt)} so'm\n` +
      `Qoldiq ${fmt(Number(have) - amt)} so'm (manfiy) bo'ladi.\n\nDavom etamizmi?`
    )) return;
    // paySupplier rad etilsa false qaytaradi — o'sha holatda forma
    // tozalanmasligi kerak.
    if (!paySupplier(pay.supplier, amt, pay.channel, pay.note || "Zavodga to'lov")) return;
    setPay({ supplier: '', amount: '', channel: 'naqd', note: '' });
  };

  // Har bir yetkazib beruvchi bo'yicha hisob
  const rows = supplierList
    .map(name => ({
      name,
      received: supplierReceivedOf(name),
      paid: supplierPaidOf(name),
      debt: supplierDebtOf(name),
    }))
    .filter(r => r.received > 0 || r.paid > 0)
    .filter(r => !search || r.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => b.debt - a.debt);

  const payList = filterByRange(
    [...supplierPayments].sort((a, b) => b.createdAt - a.createdAt),
    range
  );

  const remOf = pay.supplier ? debtOf(pay.supplier) : 0;
  useEffect(() => { setPage(1); }, [search]);
  const paged = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const formRef = useRef();
  const pick = (name) => {
    setPay({ ...pay, supplier: name, amount: '', note: '' });
    formRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    formRef.current?.querySelector('input[inputmode=decimal]')?.focus({ preventScroll: true });
  };
  const PAY_PAGE = 50;
  const [payPage, setPayPage] = useState(1);
  useEffect(() => { setPayPage(1); }, [range.from, range.to]);
  const have = { naqd: totalCashBalance, bank: totalBankBalance, click: totalClickBalance }[pay.channel] || 0;
  const histList = history !== null ? supplierPayments.filter(p => sameName(p.supplier, history)).sort((a, b) => b.createdAt - a.createdAt) : [];
  const owes = rows.filter(r => r.debt > 0).length;

  return (
    <div className="pg">
      <p className="rb-say">{totalSupplierDebt > 0 ? <>Zavodlarga jami <b>{fmt(totalSupplierDebt)} so'm</b> qarzmiz{owes > 1 && `, ${owes} ta zavodga`}.</> : "Zavodlarga qarzimiz yo'q."}</p>

      <form className="pg-f" onSubmit={handlePay} ref={formRef}>
        <h2>Zavodga pul berdim</h2>
        <div className="ld-p">
          <label className="c">Zavod<SupplierSelect value={pay.supplier} onChange={name => setPay({ ...pay, supplier: name })} placeholder="Nomini yozing" width="100%" required /></label>
          <label>Qancha<MoneyInput value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} placeholder="masalan 50 000 000" required /></label>
          <label className="c">Izoh<input value={pay.note} onChange={e => setPay({ ...pay, note: e.target.value })} placeholder="yozmasa ham bo'ladi" /></label>
        </div>
        {pay.supplier && (
          <p className={`ks-s ${remOf > 0 ? 'q' : ''}`}>{pay.supplier}: {remOf > 0 ? <><b>qarzimiz {fmt(remOf)} so'm</b>. <button type="button" className="rb-n" onClick={() => setPay({ ...pay, amount: String(remOf) })}>Hammasini to'lash</button></> : "qarzimiz yo'q"}</p>
        )}
        <div className="chips">{CH.map(([k, l]) => <button key={k} type="button" className={pay.channel === k ? 'on' : ''} onClick={() => setPay({ ...pay, channel: k })}>{l}</button>)}</div>
        <div className="pg-go"><button type="submit" className="btn">Pulni berdim</button><span>{chName(pay.channel)}da {fmt(have)} so'm bor</span></div>
      </form>

      {(rows.length > 5 || search) && <div className="pg-bar"><input type="search" placeholder="Zavod nomi" value={search} onChange={e => setSearch(e.target.value)} /></div>}
      {rows.length === 0 ? <p className="sh-ok">{search ? 'Bunday zavod topilmadi.' : "Hali zavoddan yuk olinmagan."}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Zavod</th><th className="n">Qarzimiz</th><th className="n">Olingan yuk summasi</th><th className="n">To'laganimiz</th><th /></tr></thead>
            <tbody>
              {paged.map(r => (
                <tr key={r.name}>
                  <td className="h">{r.name}</td>
                  <td className="n big" data-l="Qarzimiz">{r.debt > 0 ? fmt(r.debt) : <span className="ok">Qarz yo'q</span>}{r.paid > r.received + 0.5 && <small>oldindan to'langan {fmt(r.paid - r.received)}</small>}</td>
                  <td className="n" data-l="Olingan yuk summasi">{fmt(r.received)}</td>
                  <td className="n" data-l="To'laganimiz">{fmt(r.paid)}</td>
                  <td className="a"><div className="rb-b">
                    {r.debt > 0 && <button onClick={() => pick(r.name)}>Pul berdim</button>}
                    {r.paid > 0 && <button className="q" onClick={() => setHistory(r.name)}>To'lovlari</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>{rows.length} ta zavod</td><td className="n" data-l="Qarzimiz">{fmt(rows.reduce((s, r) => s + r.debt, 0))}</td><td className="n" data-l="Olingan yuk summasi">{fmt(rows.reduce((s, r) => s + r.received, 0))}</td><td className="n" data-l="To'laganimiz">{fmt(rows.reduce((s, r) => s + r.paid, 0))}</td><td /></tr></tfoot>
          </table>
          <Paginator total={rows.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}

      {supplierPayments.length > 0 && (
        <section className="sd-p">
          <h2 className="rt-h">Zavodlarga berilgan pullar</h2>
          <DateRangeFilter value={range} onChange={setRange} />
          {payList.length === 0 ? <p className="sh-ok">Bu kunlarda to'lov yo'q.</p> : (
            <>
              <table className="tb">
                <thead><tr><th>Zavod</th><th>Sana</th><th className="n">Summa</th><th>Qayerdan</th><th>Izoh</th><th>Kim yozgan</th><th /></tr></thead>
                <tbody>
                  {payList.slice((payPage - 1) * PAY_PAGE, payPage * PAY_PAGE).map(p => (
                    <tr key={p.id}>
                      <td className="h">{p.supplier}</td><td data-l="Sana">{p.date}</td><td className="n big" data-l="Summa">{fmt(p.amount)}</td><td data-l="Qayerdan">{chName(p.channel)}</td>
                      <td data-l="Izoh"><div className="rt-w">{p.note || '—'}</div></td><td data-l="Kim yozgan">{p.worker || '—'}</td>
                      <td className="a"><div className="rb-b"><button className="q" onClick={() => { if (window.confirm(`${p.supplier}ga berilgan ${fmt(p.amount)} so'm o'chirilsinmi?\n\nPul kassaga qaytadi, zavodga qarz ko'payadi.`)) deleteSupplierPayment(p.id); }}>O'chirish</button></div></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td>{payList.length} ta to'lov</td><td /><td className="n" data-l="Summa">{fmt(payList.reduce((s, p) => s + Number(p.amount || 0), 0))}</td><td colSpan={4} /></tr></tfoot>
              </table>
              <Paginator total={payList.length} page={payPage} setPage={setPayPage} pageSize={PAY_PAGE} />
              <div className="pg-bar">
                <ExcelExport
                  filename="Yetkazib_beruvchi_tolovlari"
                  sheetName="Tolovlar"
                  title="Zavodlarga to'lovlar"
                  columns={[
                    { header: 'Sana', value: r => r.date },
                    { header: 'Zavod', value: r => r.supplier },
                    { header: "Summa (so'm)", value: r => Number(r.amount || 0) },
                    { header: 'Kanal', value: r => chName(r.channel) },
                    { header: 'Izoh', value: r => r.note || '' },
                    { header: 'Xodim', value: r => r.worker || '' },
                  ]}
                  rows={payList}
                />
              </div>
            </>
          )}
        </section>
      )}

      {history !== null && (
        <Modal title={`${history}ga to'lovlar`} wide onClose={() => setHistory(null)}>
          <p>{histList.length} ta to'lov, jami {fmt(histList.reduce((s, p) => s + Number(p.amount || 0), 0))} so'm.</p>
          <table className="tb">
            <thead><tr><th>Sana</th><th className="n">Summa</th><th>Qayerdan</th><th>Izoh</th></tr></thead>
            <tbody>{histList.map(p => <tr key={p.id}><td className="h">{p.date}</td><td className="n big" data-l="Summa">{fmt(p.amount)}</td><td data-l="Qayerdan">{chName(p.channel)}</td><td data-l="Izoh">{p.note || '—'}</td></tr>)}</tbody>
          </table>
        </Modal>
      )}
    </div>
  );
}
