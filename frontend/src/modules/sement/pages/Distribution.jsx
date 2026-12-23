// ─────────────────────────────────────────────────────────────────────────────
// Yuk taqsimlash — bir kunlik katta yukni (masalan 1000 tn) mijozlarga
// maydalab tarqatish. Tez kiritish: mijoz + tonna → Enter. Har bir kiritma
// avtomatik SOTUVga aylanadi (sement kamayadi, narx bo'lsa qarz/kassa yangilanadi).
// Jonli qoldiq hisoblagich: bugun olingan − taqsimlangan = qolgan.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useRef, useMemo } from 'react';
import { Truck, ChevronRight } from 'lucide-react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { parseNum } from '../lib/parseNum';
import MoneyInput from '../components/MoneyInput';
import CustomerSelect from '../components/CustomerSelect';
import { todayISO, isoToRu, shiftISO, inRange, isEmptyRange, sortByDateDesc } from '../lib/dateRange';
import DateRangeFilter from '../components/DateRangeFilter';
import CustomerCard from '../components/CustomerCard';
import { openLoads } from '../lib/loadControl';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };
const timeOf = (ts) => { if (!ts || ts < 1e10) return ''; const d = new Date(ts); return [String(d.getHours()).padStart(2,'0'), String(d.getMinutes()).padStart(2,'0')].join(':'); };

const CHANNELS = [
  { v: 'nasiya', label: 'Qarzga' }, { v: 'naqd', label: 'Naqd' }, { v: 'bank', label: 'Bank' }, { v: 'click', label: 'Click' }, { v: 'avans', label: 'Avansidan' },
];

export default function Distribution() {
  const navigate = useNavigate();
  const [card, setCard] = useState(null);
  const { salesRows, addSaleRow, updateSaleRow, recvRows, soldRows, skladRows, cementOpening, currentWorker,
          warehouses, whOf, defaultWhId, currentUser, cementBalanceOf, whName } = useData();
  const myWh = currentUser?.warehouseId || defaultWhId;

  // Standart sozlamalar (har kiritmada qayta yozmaslik uchun)
  const [defChannel, setDefChannel] = useState('nasiya');
  const [wh, setWh] = useState(myWh); // qaysi skladdan taqsimlanmoqda
  // Qaysi kun ko'rilmoqda. Ilgari sahifa qattiq "bugun" ga bog'langan edi —
  // kechagi taqsimotni ko'rish uchun boshqa bo'limga o'tishga to'g'ri kelardi.
  const [day, setDay] = useState(todayISO());
  // Ko'rish rejimi: 'day' — bitta kun, 'range' — sanadan sanagacha
  const [mode, setMode] = useState('day');
  const [range, setRange] = useState({ from: todayISO(), to: todayISO() });

  // Tez kiritish formasi
  const [row, setRow] = useState({ customer: '', tons: '', price: '' });
  const tonsRef = useRef();

  // Qator tahrirlash: taqsimotda tez kiritilgani uchun xato (noto'g'ri mijoz,
  // tonna yoki narx) tez-tez uchraydi. Ilgari yagona chora — o'chirib qayta
  // kiritish edi. Endi qator joyida tahrirlanadi.
  const [editId, setEditId] = useState(null);
  const [edit, setEdit] = useState({ customer: '', tons: '', price: '', channel: 'nasiya' });

  const startEdit = (r) => {
    setEditId(r.id);
    setEdit({
      customer: r.customer || '',
      tons: String(r.tons ?? ''),
      price: String(r.pricePerTon ?? ''),
      channel: r.paymentChannel || 'naqd',
    });
  };
  const cancelEdit = () => { setEditId(null); };
  const saveEdit = (r) => {
    const tonsN  = parseNum(edit.tons);
    const priceN = parseNum(edit.price);
    if (!edit.customer)   { alert('Mijoz tanlanmagan.'); return; }
    if (!(tonsN > 0))     { alert("Tonna 0 dan katta bo'lishi kerak."); return; }
    if (!(priceN >= 0) || !isFinite(priceN)) { alert("Narx noto'g'ri kiritilgan."); return; }
    // Qoldiq tekshiruvi: tahrirda tonna oshsa ham omborda yo'q sement
    // "sotilib" ketmasin. Farq hisobga olinadi (eski tonna allaqachon yechilgan).
    const delta = tonsN - Number(r.tons || 0);
    if (delta > Number(whQoldiq || 0)) {
      if (!window.confirm(
        `Diqqat! "${whName(wh)}" skladida ${fmtT(whQoldiq)} tn sement bor.\n` +
        `Tonna ${fmtT(delta)} tn ga oshirilmoqda.\n\nBaribir davom etamizmi?`
      )) return;
    }
    // updateSaleRow rad etsa (masalan qarzga to'lov qilingan bo'lsa) forma
    // ochiq qoladi — o'zgarish saqlanmagani bilinmay qolmasin.
    if (updateSaleRow(r.id, {
      customer: edit.customer,
      tons: tonsN,
      pricePerTon: priceN,
      paymentChannel: edit.channel,
    }) === false) return;
    setEditId(null);
  };

  const t = isoToRu(day);            // tanlangan kun "kk.oo.yyyy" ko'rinishida
  const isRange = mode === 'range';
  // Kiritish faqat BUGUNGI kun ko'rilayotganda ochiq (oraliq rejimida hech qachon)
  const isToday = !isRange && day === todayISO();
  // Statistika sarlavhalaridagi davr nomi
  const kunNomi = isRange
    ? (isEmptyRange(range)
        ? 'Hammasi'
        : (range.from && range.to)
          ? `${isoToRu(range.from)} – ${isoToRu(range.to)}`
          : range.from ? `${isoToRu(range.from)} dan` : `${isoToRu(range.to)} gacha`)
    : (day === todayISO() ? 'Bugun' : t);

  // Tanlangan sklad va DAVR bo'yicha (bir kun yoki sanadan–sanagacha)
  const inSel = (r) => isRange ? inRange(r.date, range) : r.date === t;
  const todaySales = salesRows.filter(r => whOf(r) === wh && inSel(r));
  const bugunOlingan      = recvRows.filter(r => !r.pending && whOf(r) === wh && inSel(r)).reduce((s, r) => s + Number(r.tons || 0), 0);
  const bugunTaqsimlangan = todaySales.reduce((s, r) => s + Number(r.tons || 0), 0);
  const whQoldiq = cementBalanceOf(wh);

  const add = (e) => {
    e.preventDefault();
    if (!row.customer || !row.tons) return;
    const tonsN  = parseNum(row.tons);
    const priceN = parseNum(row.price);
    if (!(tonsN > 0))  { alert("Tonna 0 dan katta bo'lishi kerak."); return; }
    if (!(priceN > 0)) { alert("Narx 0 dan katta bo'lishi kerak."); return; }
    // Sklad qoldig'i tekshiruvi — "Sotish" bo'limida bor edi, taqsimlashda
    // YO'Q edi. Aynan bu yerda xato ehtimoli eng katta: yozuvlar ketma-ket
    // tez kiritiladi va omborda yo'q tonna sassiz "sotilib" ketardi.
    if (tonsN > Number(whQoldiq || 0)) {
      if (!window.confirm(
        `Diqqat! "${whName(wh)}" skladida ${fmtT(whQoldiq)} tn sement bor.\n` +
        `Taqsimlanmoqchi: ${fmtT(tonsN)} tn.\n\nBaribir davom etamizmi?`
      )) return;
    }
    // Natija tekshiriladi: rad etilsa forma tozalanmasin (taqsimlashda
    // ketma-ket tez kiritiladi — yo'qolgan qator sezilmay qolardi).
    if (!addSaleRow({
      customer: row.customer,
      tons: tonsN,
      pricePerTon: priceN,
      paymentChannel: defChannel,
      note: 'Taqsimot',
      warehouseId: wh,
      worker: currentWorker,
    })) return;
    // Narx qoladi: odatda ketma-ket mijozlarga bir xil narxda sotiladi
    setRow({ customer: '', tons: '', price: row.price });
    // Keyingi kiritma uchun mijoz maydoniga fokus — tez ishlash
    setTimeout(() => { const el = document.getElementById('dist-customer'); if (el) el.focus(); }, 30);
  };


  const lost = useMemo(() => openLoads({ recvRows, salesRows, soldRows, skladRows, cementOpening }).length, [recvRows, salesRows, soldRows, skladRows, cementOpening]);
  const yesterday = shiftISO(todayISO(), -1);
  const pickDay = (d) => { setMode('day'); setDay(d); setEditId(null); };
  const priceN = parseNum(row.price), tonsN = parseNum(row.tons);
  const list = isRange ? sortByDateDesc(todaySales) : [...todaySales].sort((a, b) => b.createdAt - a.createdAt);
  const sumAll = todaySales.reduce((s, r) => s + Number(r.tons || 0) * Number(r.pricePerTon || 0), 0);

  return (
    <div className="pg">
      {warehouses.length > 1 && (
        <div className="chips">{warehouses.map(w => <button key={w.id} className={wh === w.id ? 'on' : ''} onClick={() => setWh(w.id)}>{w.name}</button>)}</div>
      )}

      {lost > 0 && (
        <button className="sh-robot" onClick={() => navigate('/egasiz')}>
          <Truck size={24} strokeWidth={1.7} />
          <div><b>{lost} ta mashina hech kimga yozilmagan</b><small>Yuk zavoddan to'g'ri mijozga ketsa, shu yerdan yozing</small></div>
          <ChevronRight size={19} />
        </button>
      )}

      {/* Kiritish faqat BUGUN uchun: addSaleRow yozuvni bugungi sana bilan yaratadi */}
      {isToday && (
        <form className="pg-f" onSubmit={add}>
          <h2>Ombordan sotish<small>Omborda hozir {fmtT(whQoldiq)} tonna bor</small></h2>
          <div className="ld-p">
            <label className="c">Mijoz<CustomerSelect value={row.customer} onChange={val => setRow({ ...row, customer: val })} placeholder="Ismini yozing" width="100%" inputId="dist-customer" required /></label>
            <label>Necha tonna<input ref={tonsRef} type="number" step="0.01" value={row.tons} onChange={e => setRow({ ...row, tons: e.target.value })} required /></label>
            <label>1 tonna narxi<MoneyInput value={row.price} onChange={e => setRow({ ...row, price: e.target.value })} placeholder="masalan 670 000" /></label>
          </div>
          <div className="chips" role="group" aria-label="To'lov">
            {CHANNELS.map(c => <button key={c.v} type="button" className={defChannel === c.v ? 'on' : ''} aria-pressed={defChannel === c.v} onClick={() => setDefChannel(c.v)}>{c.label}</button>)}
          </div>
          <div className="pg-go"><button className="btn" type="submit">Sotdim</button>{tonsN > 0 && priceN > 0 && <b>{fmt(tonsN * priceN)} so'm</b>}</div>
        </form>
      )}

      <div className="chips">
        <button className={!isRange && day === todayISO() ? 'on' : ''} onClick={() => pickDay(todayISO())}>Bugun</button>
        <button className={!isRange && day === yesterday ? 'on' : ''} onClick={() => pickDay(yesterday)}>Kecha</button>
        <button className={isRange ? 'on' : ''} onClick={() => { setMode('range'); setRange({ from: shiftISO(todayISO(), -6), to: todayISO() }); setEditId(null); }}>Boshqa kunlar</button>
      </div>
      {isRange && <DateRangeFilter value={range} onChange={setRange} />}

      <p className="rb-say">
        {isRange ? kunNomi : isToday ? 'Bugun' : 'Kecha'} <b>{fmtT(bugunTaqsimlangan)} tonna</b> sotildi{sumAll > 0 && <>, <b>{fmt(sumAll)} so'm</b></>}. Zavoddan {fmtT(bugunOlingan)} tonna keldi.
      </p>

      {list.length === 0 ? <p className="sh-ok">Sotuv yo'q.</p> : (
        <table className="tb">
          <thead><tr><th>Mijoz</th><th>{isRange ? 'Sana' : 'Soat'}</th><th className="n">Tonna</th><th className="n">1 tonna narxi</th><th className="n">Summa</th><th>To'lov</th><th /></tr></thead>
          <tbody>
            {list.map(r => {
              const sum = Number(r.tons || 0) * Number(r.pricePerTon || 0);
              if (editId === r.id) return (
                <tr key={r.id} className="ed"><td colSpan={7}>
                  <div className="ld-p">
                    <label className="c">Mijoz<CustomerSelect value={edit.customer} onChange={val => setEdit({ ...edit, customer: val })} width="100%" /></label>
                    <label>Tonna<input type="number" step="0.01" value={edit.tons} onChange={e => setEdit({ ...edit, tons: e.target.value })} /></label>
                    <label>1 tonna narxi<MoneyInput value={edit.price} onChange={e => setEdit({ ...edit, price: e.target.value })} /></label>
                    <label>To'lov<select value={edit.channel} onChange={e => setEdit({ ...edit, channel: e.target.value })}>{CHANNELS.map(c => <option key={c.v} value={c.v}>{c.label}</option>)}</select></label>
                  </div>
                  <div className="pg-go"><button className="btn" onClick={() => saveEdit(r)}>Saqlash</button><button className="btn q" onClick={cancelEdit}>Bekor qilish</button><b>{fmt(parseNum(edit.tons) * parseNum(edit.price))} so'm</b></div>
                </td></tr>
              );
              return (
                <tr key={r.id}>
                  <td className="h"><button className="rb-n" onClick={() => setCard(r.customer)}>{r.customer}</button>{r.vehicleNo && <small>{r.vehicleNo}</small>}</td>
                  <td data-l={isRange ? 'Sana' : 'Soat'}>{isRange ? r.date : timeOf(r.createdAt)}</td>
                  <td className="n big" data-l="Tonna">{fmtT(r.tons)}</td>
                  <td className="n" data-l="1 tonna narxi">{r.pricePerTon ? fmt(r.pricePerTon) : '—'}</td>
                  <td className="n big" data-l="Summa">{sum ? fmt(sum) : '—'}</td>
                  <td data-l="To'lov">{CHANNELS.find(c => c.v === (r.paymentChannel || 'naqd'))?.label || r.paymentChannel}</td>
                  {/* O'chirish ATAYLAB yo'q: tasodifiy o'chirilsa sement qoldig'i va mijoz qarzi jimgina
                      buziladi. Rostdan kerak bo'lsa — mijoz kartochkasidagi manba oynasidan. */}
                  <td className="a"><div className="rb-b"><button onClick={() => startEdit(r)}>Tuzatish</button></div></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td>{list.length} ta sotuv</td><td /><td className="n" data-l="Tonna">{fmtT(bugunTaqsimlangan)}</td><td /><td className="n" data-l="Summa">{fmt(sumAll)}</td><td colSpan={2} /></tr></tfoot>
        </table>
      )}
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
    </div>
  );
}
