// Mijoz bilan akt sverka: ko'rish, chop etish, Excel. Hisob lib/aktView.js da (qog'oz va Excel bir xil chiqadi).
import { useRef } from 'react';
import { aktView, leftOf } from '../lib/aktView';
import { exportAktSverka } from '../lib/excelExport';
import { takenAt } from '../lib/saleTime';
import { ticketOf } from '../lib/saleTicket';
import Modal from './Modal';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };
const PAY = { naqd: 'Naqd', bank: 'Bank', click: 'Click', nasiya: 'Qarzga', avans: 'Avansidan' };
const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CSS = `
  body { font-family: Times New Roman, serif; margin:30px; color:#000; font-size:13px; }
  h2 { text-align:center; margin:0 0 4px; } h2 + p { text-align:center; margin:2px 0 12px; }
  h3 { font-size:13px; margin:16px 0 4px; }
  table { width:100%; border-collapse:collapse; margin:4px 0 8px; }
  thead { display:table-header-group; } tr { break-inside:avoid; }
  th,td { border:1px solid #000; padding:4px 7px; font-size:11px; text-align:left; }
  .n { text-align:right; white-space:nowrap; } tfoot td { font-weight:bold; } tfoot { display:table-row-group; }
  .sign { display:flex; justify-content:space-between; margin-top:40px; }`;

export default function AktSverka({ name, s, recvRows = [], company, onClose }) {
  const ref = useRef(null);
  const a = aktView(s);
  const today = new Date().toLocaleDateString('ru-RU');
  const when = (r) => { const t = takenAt(r, s.sales); return <>{r.date || '—'}{t ? ` ${t.time}` : ''}</>; };
  const ticket = (r) => ticketOf(r, s.sales, recvRows) || '—';

  const print = () => {
    const win = window.open('', '_blank');
    if (!win) { alert("Brauzer yangi oynani ochmadi. Chop etish uchun ruxsat bering."); return; }
    win.document.write(`<html><head><title>Akt sverka - ${esc(name)}</title><style>${CSS}</style></head><body>${ref.current.innerHTML}</body></html>`);
    win.document.close();
    win.print();
  };
  const excel = () => exportAktSverka(name, { sales: a.sales, debts: a.debts, advs: a.advs, summary: s, recvRows });

  return (
    <Modal title={`${name} bilan akt`} wide="xl" onClose={onClose}>
      <p>Mijozga berish uchun hisob qog'ozi: nima oldi, qancha to'ladi, qancha qoldi.</p>
      <div className="pg-go"><button className="btn" onClick={print}>Chop etish</button><button className="btn q" onClick={excel}>Excelga olish</button></div>
      <div ref={ref} className="ak">
        <h2>Akt sverka</h2>
        <p>Tashkilot: {company || 'SEMENT KORXONA'}<br />Mijoz: <b>{name}</b>, tuzilgan kuni: <b>{today}</b>
          {a.debtLeft > 0 && a.since && <><br />To'lanmagan qarz <b>{a.since}</b> kunidan boshlanadi</>}</p>
        <table>
          <thead><tr><th className="n">Jami olgan yuki</th><th className="n">Yuk summasi</th><th className="n">Qarziga to'lagani</th><th className="n">Qolgan qarzi</th>{a.advLeft > 0 && <th className="n">Qolgan avansi</th>}</tr></thead>
          <tbody><tr><td className="n">{fmtT(a.tons)} tonna</td><td className="n">{fmt(a.saleSum)} so'm</td><td className="n">{fmt(a.debtPaid)} so'm</td><td className="n"><b>{fmt(a.debtLeft)} so'm</b></td>{a.advLeft > 0 && <td className="n"><b>{fmt(a.advLeft)} so'm</b></td>}</tr></tbody>
        </table>

        {a.sales.length > 0 && <>
          <h3>Olgan yuklari ({a.sales.length} ta)</h3>
          <table>
            <thead><tr><th>#</th><th>Sana, vaqt</th><th>Tiket</th><th>Mashina</th><th className="n">Tonna</th><th className="n">1 tonna narxi</th><th className="n">Summa</th><th>To'lov</th></tr></thead>
            <tbody>{a.sales.map((r, i) => (
              <tr key={`${r._sklad ? 'k' : ''}${r.id}`}><td>{i + 1}</td><td>{when(r)}</td><td>{ticket(r)}</td><td>{r.vehicleNo || '—'}</td><td className="n">{fmtT(r.tons)}</td><td className="n">{fmt(r.pricePerTon)}</td><td className="n">{fmt(Number(r.tons || 0) * Number(r.pricePerTon || 0))}</td><td>{PAY[r.paymentChannel] || r.paymentChannel || '—'}</td></tr>
            ))}</tbody>
            <tfoot><tr><td colSpan={4}>Jami</td><td className="n">{fmtT(a.tons)}</td><td /><td className="n">{fmt(a.saleSum)}</td><td /></tr></tfoot>
          </table>
        </>}

        {a.debts.length > 0 && <>
          <h3>Qarzlari ({a.debts.length} ta)</h3>
          <table>
            <thead><tr><th>#</th><th>Sana, vaqt</th><th>Tiket</th><th className="n">Qarz</th><th className="n">To'lagani</th><th className="n">Qolgani</th><th>Izoh</th></tr></thead>
            <tbody>{a.debts.map((r, i) => (
              <tr key={r.id}><td>{i + 1}</td><td>{when(r)}</td><td>{ticket(r)}</td><td className="n">{fmt(r.amount)}</td><td className="n">{fmt(r.paid)}</td><td className="n"><b>{fmt(leftOf(r))}</b></td><td>{r.note || '—'}</td></tr>
            ))}</tbody>
            <tfoot><tr><td colSpan={3}>Jami</td><td className="n">{fmt(a.debtSum)}</td><td className="n">{fmt(a.debtPaid)}</td><td className="n">{fmt(a.debtLeft)}</td><td /></tr></tfoot>
          </table>
        </>}

        {a.advs.length > 0 && <>
          <h3>Oldindan bergan puli ({a.advs.length} ta)</h3>
          <table>
            <thead><tr><th>#</th><th>Sana</th><th className="n">Bergan puli</th><th className="n">Ishlatilgani</th><th className="n">Qolgani</th><th>Izoh</th></tr></thead>
            <tbody>{a.advs.map((r, i) => (
              <tr key={r.id}><td>{i + 1}</td><td>{r.date || '—'}</td><td className="n">{fmt(r.amount)}</td><td className="n">{fmt(r.used)}</td><td className="n"><b>{fmt(leftOf(r, 'used'))}</b></td><td>{r.note || '—'}</td></tr>
            ))}</tbody>
            <tfoot><tr><td colSpan={2}>Jami</td><td className="n">{fmt(a.advSum)}</td><td className="n">{fmt(a.advUsed)}</td><td className="n">{fmt(a.advLeft)}</td><td /></tr></tfoot>
          </table>
        </>}

        {a.payments.length > 0 && <>
          <h3>Qarziga to'lagan pullari ({a.payments.length} ta)</h3>
          <table>
            <thead><tr><th>#</th><th>Sana</th><th className="n">Summa</th><th>Qanday to'ladi</th><th>Izoh</th><th>Kim oldi</th></tr></thead>
            <tbody>{a.payments.map((p, i) => (
              <tr key={i}><td>{i + 1}</td><td>{p.date || '—'}</td><td className="n">{fmt(p.amount)}</td><td>{PAY[p.channel] || p.channel || '—'}</td><td>{p.note || '—'}</td><td>{p.worker || '—'}</td></tr>
            ))}</tbody>
            <tfoot><tr><td colSpan={2}>Jami</td><td className="n">{fmt(a.paySum)}</td><td colSpan={3} /></tr></tfoot>
          </table>
        </>}
        <div className="sign"><span>Mas'ul: _______________</span><span>Mijoz: _______________</span></div>
      </div>
    </Modal>
  );
}
