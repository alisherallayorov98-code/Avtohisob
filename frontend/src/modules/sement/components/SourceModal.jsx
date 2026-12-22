// ─────────────────────────────────────────────────────────────────────────────
// "Bu yozuv qayerdan keldi?" oynasi — hisobotdagi/mijoz kartochkasidagi bitta
// qatorning to'liq izi: qaysi hujjatdan kelgan, kim va qachon kiritgan, undan
// yana nima yaratilgan. Va eng muhimi — SHU YERDAN tuzatish.
//
// Nima uchun kerak: mijoz kartochkasida xato ko'rinadi, lekin xato qilingan
// yozuv boshqa bo'limda yotadi (yoki umuman ro'yxati yo'q — ulgurji sotuv).
// Bir oydan keyin uni topish deyarli imkonsiz edi.
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { kindMeta, rowFields, sourceChain, derivedRows, editHint, fmtCreated } from '../lib/rowSource';
import { parseNum } from '../lib/parseNum';
import { canOpen } from '../menu';
import CustomerSelect from './CustomerSelect';
import Modal from './Modal';
import MoneyInput from './MoneyInput';

const PAY = { naqd: 'Naqd', bank: 'Bank', click: 'Click', nasiya: 'Qarzga', avans: 'Avansidan' };

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };
const DATE_RE = /^\d{2}\.\d{2}\.\d{4}$/;

export default function SourceModal({ kind, row, onClose }) {
  const data = useData();
  const navigate = useNavigate();
  const { updateSaleRow, deleteSaleRow } = data;

  // Zanjir ichida yurish: "manbaga o'tish" bosilganda shu oynaning o'zi
  // o'sha yozuvga almashadi (yangi oyna ochilmaydi).
  const [cur, setCur] = useState({ kind, row });
  const [edit, setEdit] = useState(null);

  const meta    = kindMeta(cur.kind);
  const chain   = sourceChain(cur.kind, cur.row, data);
  const derived = derivedRows(cur.kind, cur.row, data);
  const fields  = rowFields(cur.kind, cur.row);
  const hint    = editHint(cur.kind, cur.row);
  // Ulgurji sotuvning alohida ro'yxati yo'q — shuning uchun aynan shu oynada
  // tahrirlanadi. Qolgan turlar o'z bo'limida tahrirlanadi.
  const canEditHere = cur.kind === 'sale';
  const canGo = !!meta.route && canOpen(meta.route, data.currentUser?.role || '');

  const jump = (k, r) => { if (r) { setEdit(null); setCur({ kind: k, row: r }); } };
  const goSection = () => {
    const m = kindMeta(cur.kind);
    if (!m.route) return;
    onClose();
    navigate(`${m.route}?focus=${cur.row.id}`);
  };

  const startEdit = () => setEdit({
    customer: cur.row.customer || '',
    tons: String(cur.row.tons ?? ''),
    pricePerTon: String(cur.row.pricePerTon ?? ''),
    paymentChannel: cur.row.paymentChannel || 'naqd',
    date: cur.row.date || '',
    note: cur.row.note || '',
  });

  const saveEdit = () => {
    const tonsN  = parseNum(edit.tons);
    const priceN = parseNum(edit.pricePerTon);
    if (!edit.customer) { alert('Mijoz tanlanmagan.'); return; }
    if (!(tonsN > 0))   { alert("Tonna 0 dan katta bo'lishi kerak."); return; }
    if (!(priceN >= 0) || !isFinite(priceN)) { alert("Narx noto'g'ri kiritilgan."); return; }
    if (edit.date && !DATE_RE.test(edit.date)) { alert('Sanani 01.12.2026 kabi yozing.'); return; }
    if (updateSaleRow(cur.row.id, {
      customer: edit.customer, tons: tonsN, pricePerTon: priceN,
      paymentChannel: edit.paymentChannel, date: edit.date, note: edit.note,
    }) === false) return;
    // Yangilangan qatorni qayta o'qiymiz (avansUsed va h.k. o'zgargan bo'lishi mumkin)
    const fresh = (data.salesRows || []).find(r => r.id === cur.row.id);
    setCur({ kind: 'sale', row: fresh ? { ...fresh, ...{
      customer: edit.customer, tons: tonsN, pricePerTon: priceN,
      paymentChannel: edit.paymentChannel, date: edit.date, note: edit.note,
    } } : cur.row });
    setEdit(null);
    alert('Saqlandi. Qarz, kassa va avans qaytadan hisoblandi.');
  };

  const removeSale = () => {
    if (!window.confirm(
      `Bu sotuv o'chirilsinmi?\n\n${cur.row.customer} · ${fmtT(cur.row.tons)} tn · ` +
      `${fmt(Number(cur.row.tons || 0) * Number(cur.row.pricePerTon || 0))} so'm\n\n` +
      `Sement qoldig'i qaytadi, undan yaratilgan qarz/kassa yozuvlari ham o'chadi.`
    )) return;
    if (deleteSaleRow(cur.row.id) !== false) { onClose(); }
  };

  const made = fmtCreated(cur.row.createdAt || cur.row.id);
  const set = (k) => (e) => setEdit(p => ({ ...p, [k]: e.target.value }));
  const editable = canEditHere && !cur.row.auto;

  return (
    <Modal title={meta.title} onClose={onClose} wide>
      <p className="pg-t">{[made && `Yozilgan vaqti: ${made}`, cur.row.worker && `yozgan: ${cur.row.worker}`].filter(Boolean).join(', ')}</p>

      {!edit ? (
        <table className="tb src"><tbody>
          {fields.filter(f => f.label !== 'Kiritilgan vaqt' && f.label !== 'Kim kiritdi').map((f, i) => <tr key={i}><td>{f.label}</td><td className="big">{f.value}</td></tr>)}
        </tbody></table>
      ) : (
        <div className="pg-f">
          <div className="ld-p">
            <label className="c">Mijoz<CustomerSelect value={edit.customer} onChange={v => setEdit(p => ({ ...p, customer: v }))} placeholder="Mijoz" width="100%" /></label>
            <label>Sana<input value={edit.date} onChange={set('date')} placeholder="01.12.2026" /></label>
          </div>
          <div className="ld-p">
            <label>Tonna<MoneyInput value={edit.tons} onChange={set('tons')} /></label>
            <label>1 tonna narxi<MoneyInput value={edit.pricePerTon} onChange={set('pricePerTon')} /></label>
            <label>Qanday to'laydi<select value={edit.paymentChannel} onChange={set('paymentChannel')}>{Object.entries(PAY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </div>
          <div className="ld-p"><label className="c">Izoh<input value={edit.note} onChange={set('note')} /></label></div>
          <p className="ks-s">{parseNum(edit.tons) > 0 && parseNum(edit.pricePerTon) >= 0 ? <>Jami <b>{fmt(parseNum(edit.tons) * parseNum(edit.pricePerTon))} so'm</b>. </> : null}Saqlansa, shu sotuvning qarzi, kassadagi puli va avansi qaytadan hisoblanadi.</p>
          <div className="pg-go ks-e"><button className="btn" onClick={saveEdit}>Saqlash</button><button className="btn q" onClick={() => setEdit(null)}>Bekor qilish</button></div>
        </div>
      )}

      {hint && !edit && <p className="im ks-e">{hint}</p>}

      {chain.length > 1 && <>
        <h3 className="rt-h">Bu yozuv nimadan chiqqan</h3>
        {chain.slice(1).map((c, i) => <Link key={i} title={kindMeta(c.kind).title} text={[c.row.date, c.why].filter(Boolean).join('. ')} onOpen={() => jump(c.kind, c.row)} />)}
      </>}
      {derived.length > 0 && <>
        <h3 className="rt-h">{cur.kind === 'advance' ? 'Bu avans nimalarga ketgan' : "Bu yozuvdan o'zi chiqqanlar"}</h3>
        {derived.map((d, i) => <Link key={i} title={kindMeta(d.kind).title} text={d.label} bad={d.note} onOpen={d.row && (() => jump(d.kind, d.row))} />)}
      </>}

      {!edit && (editable || canGo) && (
        <div className="pg-go ks-e">
          {editable && <button className="btn" onClick={startEdit}>Tuzatish</button>}
          {canGo && <button className="btn q" onClick={goSection}>{meta.section} sahifasida ochish</button>}
          {editable && <button className="btn q bad" onClick={removeSale}>O'chirish</button>}
        </div>
      )}
    </Modal>
  );
}

function Link({ title, text, bad, onOpen }) {
  return <div className="sh-li"><div><b>{title}</b><small>{text}</small>{bad && <small className="bad">{bad}</small>}</div>{onOpen && <button className="sh-go" onClick={onOpen}>Ochish</button>}</div>;
}
