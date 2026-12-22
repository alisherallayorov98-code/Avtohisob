import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from '../router';
import { useData } from '../context/DataContext';
import { api } from '../api';
import CustomerSelect from '../components/CustomerSelect';
import { custRows, sameName, findCust } from '../lib/customerRef';
import { parseNum } from '../lib/parseNum';
import MoneyInput from '../components/MoneyInput';
import ExpenseTypeSelect from '../components/ExpenseTypeSelect';
import ExpenseReport from '../components/ExpenseReport';
import { printSaleReceipt } from '../lib/receipt';
import { customerSummary } from '../lib/customerSummary';
import NotifyModal from '../components/NotifyModal';
import ExcelExport from '../components/ExcelExport';
import CustomerCard from '../components/CustomerCard';
import DateRangeFilter from '../components/DateRangeFilter';
import Paginator from '../components/Paginator';
import { filterByRange } from '../lib/dateRange';
import { isTransferRow } from '../lib/transferRow';
import { useFocusRow, FOCUS_STYLE } from '../lib/useFocusRow';

const fmt   = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const toDay = () => new Date().toLocaleDateString('ru-RU');
const timeStr = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const CH = [
  { v: 'naqd',  icon: '💵', label: 'Naqd',  color: '#0b5cad' },
  { v: 'bank',  icon: '🏦', label: 'Bank',  color: '#15803d' },
  { v: 'click', icon: '📱', label: 'Click', color: '#7c3aed' },
];

const TRANSFERS = [
  { v: 'bank_to_naqd',  label: '🏦→💵 Bank→Naqd',   from: 'bank',  to: 'naqd'  },
  { v: 'naqd_to_bank',  label: '💵→🏦 Naqd→Bank',   from: 'naqd',  to: 'bank'  },
  { v: 'bank_to_click', label: '🏦→📱 Bank→Click',  from: 'bank',  to: 'click' },
  { v: 'click_to_bank', label: '📱→🏦 Click→Bank',  from: 'click', to: 'bank'  },
  { v: 'naqd_to_click', label: '💵→📱 Naqd→Click',  from: 'naqd',  to: 'click' },
  { v: 'click_to_naqd', label: '📱→💵 Click→Naqd',  from: 'click', to: 'naqd'  },
];

const OP_LABELS = {
  sale: '📦 Sotuv', sklad_sale: '🏗 Sklad', sklad_nasiya: '⚠️ Sklad Nasiya',
  debt_payment: '💰 Qarz to\'lovi', advance: '🔄 Avans', salary: '👔 Oylik',
  supplier_payment: '🏭 Zavod', transfer: '↔️ O\'tkazma', recv: '🏗 Sement olish',
};

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ msg, onHide }) {
  useEffect(() => {
    if (msg) { const t = setTimeout(onHide, 2500); return () => clearTimeout(t); }
  }, [msg, onHide]);
  if (!msg) return null;
  return (
    <div style={{
      position: 'fixed', top: 80, left: '50%', transform: 'translateX(-50%)',
      background: '#0f172a', color: '#fff', padding: '11px 22px', borderRadius: 10,
      fontWeight: 600, fontSize: 14, zIndex: 9999, boxShadow: '0 10px 30px rgba(15,23,42,0.3)',
      pointerEvents: 'none',
    }}>✅ {msg}</div>
  );
}

// ── Kanal tugmalari ────────────────────────────────────────────────────────────
function ChanBtns({ value, onChange, extra = [] }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {[...CH, ...extra].map(c => (
        <button key={c.v} type="button" onClick={() => onChange(c.v)} style={{
          padding: '7px 14px', cursor: 'pointer', fontWeight: 600, fontSize: 13, borderRadius: 999,
          border: `1px solid ${value === c.v ? c.color : '#cbd5e1'}`,
          background: value === c.v ? c.color : '#fff',
          color: value === c.v ? '#fff' : '#475569',
        }}>{c.icon} {c.label}</button>
      ))}
    </div>
  );
}

// ── Yordamchilar ──────────────────────────────────────────────────────────────
function FRow({ children }) {
  return <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10, alignItems: 'flex-end' }}>{children}</div>;
}
function Field({ label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <label style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{label}</label>
      {children}
    </div>
  );
}
// ── Mijozning joriy holati (qarz / avans / sof balans) ───────────────────────
// Kassirning eng muhim himoyasi: mijoz "qarzim yo'q" desa ham, ekranda
// haqiqiy raqam turadi. Shuning uchun kichik yozuv emas — ko'zga tashlanadigan
// panel, va KIRIM, CHIQIM, SOTISH (kg) — uchalasida ham bir xil ko'rinadi.
function CustStateBar({ state, name }) {
  if (!state) return null;
  const { debt, adv, balans } = state;
  const qarzdor = debt > 0;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
      margin: '2px 0 12px', padding: '9px 14px', borderRadius: 10,
      border: `1px solid ${qarzdor ? '#fecaca' : adv > 0 ? '#a5f3fc' : '#bbf7d0'}`,
      background: qarzdor ? '#fef2f2' : adv > 0 ? '#ecfeff' : '#f0fdf4',
    }}>
      <span style={{ fontSize: 12, color: '#555', fontWeight: 'bold' }}>👤 {name}</span>
      <span style={{ fontSize: 13, color: qarzdor ? '#dc2626' : '#9e9e9e', fontWeight: 'bold' }}>
        ⚠️ Qarz: <span style={{ fontFamily: 'monospace', fontSize: 15 }}>{fmt(debt)}</span> so'm
      </span>
      <span style={{ fontSize: 13, color: adv > 0 ? '#00838f' : '#9e9e9e', fontWeight: 'bold' }}>
        🅰️ Avans: <span style={{ fontFamily: 'monospace', fontSize: 15 }}>{fmt(adv)}</span> so'm
      </span>
      <span style={{
        marginLeft: 'auto', fontSize: 12, padding: '3px 10px', borderRadius: 12, fontWeight: 'bold',
        background: balans < 0 ? '#dc2626' : balans > 0 ? '#00838f' : '#9e9e9e', color: '#fff',
      }}>
        {balans < 0 ? `Bizga qarzdor: ${fmt(-balans)} so'm`
          : balans > 0 ? `Puli bizda: ${fmt(balans)} so'm`
          : 'Hisob toza'}
      </span>
    </div>
  );
}

function SaveBtn({ color, label }) {
  return (
    <div style={{ marginTop: 12 }}>
      <button type="submit" style={{
        padding: '10px 28px', background: color, color: '#fff', border: 'none',
        borderRadius: 10, cursor: 'pointer', fontWeight: 600, fontSize: 14, boxShadow: `0 4px 12px ${color}40`,
      }}>{label}</button>
    </div>
  );
}
const inp = { padding: '8px 11px', fontSize: 13, border: '1px solid #cbd5e1', borderRadius: 8, fontFamily: 'inherit', background: '#fff' };

// ── Asosiy komponent ──────────────────────────────────────────────────────────
export default function Kassir() {
  const data = useData();
  const {
    cashRows, addCashRow, updateCashRow, deleteCashRow,
    bankRows, addBankRow, updateBankRow, deleteBankRow,
    clickRows, addClickRow, updateClickRow, deleteClickRow,
    deleteTransfer,
    totalCashBalance, totalBankBalance, totalClickBalance,
    payCustomerDebt, addAdvanceRow,
    advanceBalanceOf, debtRows,
    salesRows,
    appSettings, currentWorker, setCurrentWorker, workers,
    addSkladSotuv, totalSkladKg, skladRows, updateSkladRow, deleteSkladSotuv,
    cementTypes, skladKgByType, skladKgUntyped, currentUser, custRef,
    customers,
  } = data;
  const isAdmin = currentUser?.role === 'admin';

  // ── Tab holati ────────────────────────────────────────────────────────────────
  // Boshqa sahifadan ?tab=chiqim&mijoz=Ism bilan kelinsa — o'sha bo'lim, mijoz tanlangan holda ochiladi
  const [sp] = useSearchParams();
  const wantTab = sp.get('tab');
  const wantCust = sp.get('mijoz') || '';
  const tabOk = (t) => ['kirim', 'chiqim', 'sotuv'].includes(t) || (t === 'xarajat' && isAdmin);
  const [tab, setTab]     = useState(() => tabOk(wantTab) ? wantTab : 'kirim');
  useEffect(() => { if (tabOk(wantTab)) setTab(wantTab); if (wantCust) setKirim(k => ({ ...k, customer: wantCust })); }, [wantTab, wantCust]); // eslint-disable-line react-hooks/exhaustive-deps
  const [toast, setToast] = useState('');
  const showToast = useCallback((msg) => setToast(msg), []);

  // ── Formalar ─────────────────────────────────────────────────────────────────
  const [kirim,  setKirim]  = useState({ customer: '', amount: '', note: '', channel: 'naqd' });
  const [chiqim, setChiqim] = useState({ customer: '', amount: '', note: '', channel: 'naqd', isTransfer: false, tDir: 'bank_to_naqd', expenseType: '' });
  const [sklad,  setSklad]  = useState({ customer: '', kg: '', pricePerKg: '', channel: 'naqd', note: '', cementType: '' });

  // ── Modallar ──────────────────────────────────────────────────────────────────
  const [notifyRow,    setNotifyRow]    = useState(null);
  const [card,         setCard]         = useState(null);
  const [editRow,      setEditRow]      = useState(null); // { row, channel }
  const [editSkladRow, setEditSkladRow] = useState(null);
  const [notifyConfirm, setNotifyConfirm] = useState(null); // { customer, amount, channel }

  // ── Sklad tarixi filter ────────────────────────────────────────────────────────
  const [skladSearch, setSkladSearch] = useState('');
  const [skladRange,  setSkladRange]  = useState({ from: '', to: '' });
  const [skladPage,   setSkladPage]   = useState(1);
  useEffect(() => { setSkladPage(1); }, [skladSearch, skladRange.from, skladRange.to]);

  // ── Mijoz holati ──────────────────────────────────────────────────────────────
  // Kassir HAR QANDAY amalda (kirim, chiqim, chakana sotuv) mijozning joriy
  // qarzi/avansini ko'rib turishi shart: aks holda mijoz "qarzim yo'q" deb
  // pul yoki yuk olib ketishi mumkin. Ilgari bu faqat "Kirim" tabida bor edi.
  const custState = (name) => {
    const n = String(name || '').trim();
    if (!n) return null;
    const debt = custRows(debtRows, custRef(n)).reduce((s, r) => s + Math.max(0, Number(r.amount) - Number(r.paid)), 0);
    const adv  = advanceBalanceOf(n);
    // Chiqimda bu maydon xarajat GURUHI ham bo'lishi mumkin ("Ishxona
    // xarajatlari") — bazada mijoz emas va qarz/avansi ham yo'q: panel
    // ko'rsatilmaydi. Lekin bazaga kiritilmagan, ammo QARZI bor nomda
    // (import qilingan eski qoldiq) panel baribir chiqadi — aks holda
    // aynan eng muhim holat yashirin qolardi.
    if (!findCust(customers, n) && debt === 0 && adv === 0) return null;
    return { debt, adv, balans: adv - debt };
  };
  const custDebt = custState(kirim.customer)?.debt ?? 0;
  const custAdv  = custState(kirim.customer)?.adv  ?? 0;
  // Sklad (kg) sotuvida "avansdan" tanlanganda ko'rsatiladigan qoldiq
  const skladCustAdv = sklad.customer ? advanceBalanceOf(sklad.customer) : 0;

  const addRow = (channel, amount, desc, customer = '', extra = {}) => {
    const fn = { naqd: addCashRow, bank: addBankRow, click: addClickRow }[channel];
    if (fn) fn(amount, desc, toDay(), customer, extra);
  };

  // ── KIRIM ────────────────────────────────────────────────────────────────────
  const submitKirim = (e) => {
    e.preventDefault();
    // parseNum: "12 500" kabi probelli yozuv Number() da NaN berardi va
    // `if (!amt) return` tufayli forma JIMGINA hech narsa qilmasdi.
    // Musbat tekshiruvi: manfiy summa `!amt` dan o'tib ketib, qarz to'lovi
    // yoki avans sifatida teskari yozilardi.
    const amt = parseNum(kirim.amount);
    if (!(amt > 0)) { alert("Summa 0 dan katta bo'lishi kerak."); return; }
    if (kirim.customer) {
      const res = payCustomerDebt(kirim.customer, amt, kirim.channel, kirim.note);
      if (res.applied === 0) {
        addAdvanceRow(kirim.customer, amt, kirim.note, kirim.channel);
        showToast(`${fmt(amt)} so'm avans sifatida qabul qilindi`);
      } else if (res.leftover > 0) {
        addAdvanceRow(kirim.customer, res.leftover, `${kirim.note} (ortiqcha)`, kirim.channel);
        showToast(`${fmt(res.applied)} qarz ✓ · ${fmt(res.leftover)} avans`);
      } else {
        showToast(`${fmt(res.applied)} so'm qarz to'lovi qabul qilindi`);
      }
      // Mijozga Telegram xabari (faqat haqiqiy qarz to'lovi bo'lsa)
      if (res.applied > 0) {
        const remainDebt = Math.max(0, custDebt - res.applied);
        api.notifyCustomerPayment(kirim.customer, res.applied, kirim.channel, remainDebt).catch(() => {});
      }
    } else {
      addRow(kirim.channel, amt, kirim.note, kirim.customer);
      showToast(`+${fmt(amt)} so'm kirim`);
    }
    setKirim({ customer: '', amount: '', note: '', channel: 'naqd' });
  };

  // ── CHIQIM ───────────────────────────────────────────────────────────────────
  const submitChiqim = (e) => {
    e.preventDefault();
    // Manfiy summa bu yerda ayniqsa xavfli edi: `addRow(channel, -amt)` da
    // -(-5000) = +5000 bo'lib, CHIQIM o'rniga KIRIM yozilardi.
    const amt = parseNum(chiqim.amount);
    if (!(amt > 0)) { alert("Summa 0 dan katta bo'lishi kerak."); return; }
    if (chiqim.isTransfer) {
      const opt = TRANSFERS.find(o => o.v === chiqim.tDir);
      if (!opt) return;
      // Manbadagi qoldiqni tekshiramiz: ilgari cheklov yo'q edi va bankda
      // 1 mln turganda 10 mln "o'tkazish" mumkin edi — natijada bank qoldig'i
      // manfiyga tushib, kassa hisoboti haqiqatga mos kelmay qolardi.
      const balOf = { naqd: totalCashBalance, bank: totalBankBalance, click: totalClickBalance };
      const from = Number(balOf[opt.from] || 0);
      if (amt > from + 0.001) {
        alert(`O'tkazish uchun mablag' yetarli emas.\n\n${opt.label}\nQoldiq: ${fmt(from)} so'm\nO'tkazmoqchisiz: ${fmt(amt)} so'm`);
        return;
      }
      const tag = `↔️ ${opt.label}${chiqim.note ? ': ' + chiqim.note : ''}`;
      // Juftlik bitta transferId bilan bog'lanadi:
      //   · kunlik kirim/chiqim yig'indisi o'tkazmani chetlab o'tishi kerak,
      //     buni izoh matniga qarab aniqlash mo'rt edi (izohni "↔️" bilan
      //     boshlagan oddiy yozuv ham o'tkazma sanalardi);
      //   · juftlikning BIR tomonini tahrirlash mumkin edi — masalan naqddagi
      //     +1 mln ni 2 mln qilsa, bankdan 1 mln chiqib naqdga 2 mln kirardi
      //     va 1 mln yo'qdan paydo bo'lardi. Endi bunday yozuvda summa
      //     tahrirlanmaydi (EditModal).
      const tid = `tr${Date.now()}`;
      addRow(opt.from, -amt, tag, '', { transfer: true, transferId: tid });
      addRow(opt.to,   +amt, tag, '', { transfer: true, transferId: tid });
      showToast(`${fmt(amt)} so'm o'tkazildi`);
    } else {
      // Xarajat turi kiritilgan bo'lsa — izohning oldiga qo'shamiz (jurnalda
      // ko'rinishi uchun) va alohida maydon sifatida ham saqlaymiz (hisobot uchun).
      // Qoldiq tekshiruvi — o'tkazmada bor edi, oddiy chiqimda YO'Q edi:
      // kassada 1 mln turganda 5 mln chiqim yozish mumkin edi va qoldiq
      // jimgina manfiyga tushardi. Bloklamaymiz (eski sanadagi yozuvni
      // kiritayotganda qoldiq vaqtincha manfiy bo'lishi mumkin), lekin
      // xodim buni bilib turib tasdiqlasin.
      const balOf = { naqd: totalCashBalance, bank: totalBankBalance, click: totalClickBalance };
      const have  = Number(balOf[chiqim.channel] || 0);
      if (amt > have + 0.001) {
        const chLabel = (CH.find(c => c.v === chiqim.channel) || {}).label || chiqim.channel;
        if (!window.confirm(
          `Diqqat: ${chLabel} qoldig'idan ko'p chiqim.\n\n` +
          `Qoldiq: ${fmt(have)} so'm\nChiqim: ${fmt(amt)} so'm\n` +
          `Yozilsa qoldiq ${fmt(have - amt)} so'm (manfiy) bo'ladi.\n\nDavom etamizmi?`
        )) return;
      }
      const xt = (chiqim.expenseType || '').trim();
      const fullDesc = xt ? (chiqim.note ? `${xt} — ${chiqim.note}` : xt) : chiqim.note;
      addRow(chiqim.channel, -amt, fullDesc, chiqim.customer, xt ? { expenseType: xt } : {});
      showToast(`-${fmt(amt)} so'm chiqim`);
      // Haydovchiga Telegram xabari (agar mijoz haydovchi bo'lsa)
      if (chiqim.customer) {
        const { drivers = [] } = data;
        const isDriver = drivers.some(d => sameName(d.name, chiqim.customer));
        if (isDriver) {
          api.notifyDriverPayment(chiqim.customer, amt, chiqim.channel)
            .then(r => { if (!r.ok) showToast(`⚠️ Bot xabari: ${r.error || 'Yuborilmadi'}`); })
            .catch(() => {});
        }
      }
    }
    setChiqim({ customer: '', amount: '', note: '', channel: 'naqd', isTransfer: false, tDir: 'bank_to_naqd', expenseType: '' });
  };

  // ── SKLAD SOTUV (kg) ─────────────────────────────────────────────────────────
  const submitSklad = (e) => {
    e.preventDefault();
    if (!sklad.customer || !sklad.kg || !sklad.pricePerKg) return;
    const kgWant = parseNum(sklad.kg);
    const prcWant = parseNum(sklad.pricePerKg);
    if (!(kgWant > 0)) { alert("Kilogramm 0 dan katta bo'lishi kerak."); return; }
    if (!(prcWant > 0)) { alert("Narx 0 dan katta bo'lishi kerak."); return; }
    // Tur tanlangan bo'lsa — AYNAN SHU TURNING qoldig'i tekshiriladi.
    // Ilgari faqat umumiy qoldiq tekshirilardi: 450 markadan 1000 kg bo'lsa,
    // 550 markadan hech narsa bo'lmasa ham 550 ni sotish mumkin edi.
    if (sklad.cementType) {
      const typeKg = Number(skladKgByType[sklad.cementType] || 0);
      if (typeKg < kgWant) {
        alert(`"${sklad.cementType}" bo'yicha sklad qoldig'i yetarli emas.\nQoldiq: ${fmt(typeKg)} kg`);
        return;
      }
    } else if (totalSkladKg < kgWant) {
      alert(`Sklad qoldig'i yetarli emas. Qoldiq: ${fmt(totalSkladKg)} kg`); return;
    }
    const created = addSkladSotuv({ customer: sklad.customer, kg: kgWant, pricePerKg: prcWant, channel: sklad.channel, note: sklad.note, cementType: sklad.cementType });
    // DIQQAT: toast FAQAT sotuv haqiqatan yaratilgandan keyin. Ilgari u
    // shartdan oldin turardi — addSkladSotuv ichki tekshiruvda rad etsa ham
    // (alert chiqib) ustidan "sotildi" xabari ko'rinib, xodim sotuv bo'ldi
    // deb o'ylardi.
    if (!created) return;
    showToast(`${kgWant} kg sotildi — ${fmt(kgWant * prcWant)} so'm`);
    {
      const kgAbs = Math.abs(kgWant);
      const q = customerSummary(created.customer, data).qolganQarz;
      // Chek (naqd/bank/click uchun)
      if (sklad.channel !== 'nasiya') {
        printSaleReceipt({
          customer: created.customer, tons: (kgAbs / 1000).toFixed(3),
          pricePerTon: prcWant * 1000,
          paymentChannel: created.channel,
          note: `${created.note || ''} (${kgAbs} kg)`,
          date: created.date, worker: currentWorker,
        }, { appName: appSettings?.appName || 'SEMENT', phone: appSettings?.companyPhone || '', address: appSettings?.companyAddress || '', qolganQarz: q });
      }
      // Mijozga Telegram xabari. Nasiyada butun summa, avansda esa faqat
      // avans YETMAGAN qismi qarzga yoziladi (state hali yangilanmagan,
      // shuning uchun qo'lda qo'shamiz).
      const saleSum = kgAbs * prcWant;
      const extraDebt = sklad.channel === 'nasiya' ? saleSum
                      : sklad.channel === 'avans'  ? Math.max(0, saleSum - Number(created.advanceUsed || 0))
                      : 0;
      api.notifyCustomerSale(created.customer, kgAbs, sklad.cementType, prcWant, sklad.channel, Math.max(0, q + extraDebt)).catch(() => {});
    }
    setSklad({ customer: '', kg: '', pricePerKg: '', channel: 'naqd', note: '', cementType: '' });
  };

  // ── Sklad cheki ──────────────────────────────────────────────────────────────
  const printSkladChek = (sale) => {
    const kgAbs = Math.abs(Number(sale.kg));
    const q = customerSummary(sale.customer, data).qolganQarz;
    printSaleReceipt({
      customer: sale.customer, tons: (kgAbs / 1000).toFixed(3),
      pricePerTon: Number(sale.pricePerKg) * 1000,
      paymentChannel: sale.channel,
      note: `${sale.note || ''} (${kgAbs} kg)`,
      date: sale.date, worker: sale.worker || '',
    }, { appName: appSettings?.appName || 'SEMENT', phone: appSettings?.companyPhone || '', address: appSettings?.companyAddress || '', qolganQarz: q });
  };

  // ── Kassa yozuvi tahrirlash ───────────────────────────────────────────────────
  const saveEdit = (fields) => {
    if (!editRow) return;
    const { row, channel } = editRow;
    const fn = { naqd: updateCashRow, bank: updateBankRow, click: updateClickRow }[channel];
    if (fn) fn(row.id, fields);
    setEditRow(null);
    showToast('Saqlandi');
    // Mijozga xabar yuborish so'rash — FAQAT Telegram ulangan bo'lsa
    if (row.customer && fields.amount !== undefined) {
      const { customers = [] } = data;
      const cust = findCust(customers, row.customer);
      if (cust?.telegramChatId) {
        setNotifyConfirm({ customer: row.customer, amount: Math.abs(Number(fields.amount)), channel });
      }
    }
  };

  // ── Jurnal yozuvini o'chirish ────────────────────────────────────────────────
  const handleDelTransfer = (r) => {
    if (!window.confirm(
      `O'tkazma bekor qilinsinmi?\n\n${r.desc || ''}\n\n` +
      `Juftligi (chiqim + kirim) birga o'chadi, qoldiqlar tiklanadi.`
    )) return;
    if (deleteTransfer(r.transferId)) showToast("O'tkazma bekor qilindi");
  };

  const handleDelRow = (r) => {
    const amt = Math.abs(Number(r.amount || 0));
    if (!window.confirm(
      `Yozuv o'chirilsinmi?\n\n${r.desc || ''}\n${fmt(amt)} so'm\n\nBu amalni qaytarib bo'lmaydi.`
    )) return;
    const fn = { naqd: deleteCashRow, bank: deleteBankRow, click: deleteClickRow }[r._ch];
    if (fn) { fn(r.id); showToast("O'chirildi"); }
  };

  // ── Sklad tarixi ─────────────────────────────────────────────────────────────
  const SK_PAGE = 50;
  const sortedSklad = [...(skladRows || []).filter(r => r.type === 'chiqim')]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const filteredSklad = filterByRange(
    sortedSklad.filter(r =>
      !skladSearch ||
      (r.customer || '').toLowerCase().includes(skladSearch.toLowerCase()) ||
      (r.note || '').toLowerCase().includes(skladSearch.toLowerCase())
    ),
    skladRange
  );
  const pagedSklad = filteredSklad.slice((skladPage - 1) * SK_PAGE, skladPage * SK_PAGE);
  // Mijoz kartochkasidagi "manba" oynasidan chakana sotuvga o'tilganda
  // (?focus=id) shu qator ajratib ko'rsatiladi.
  const { rowRef: focusRef, isFocused } = useFocusRow(filteredSklad, SK_PAGE, setSkladPage);
  const totalSkladKgSold  = sortedSklad.reduce((s, r) => s + Math.abs(Number(r.kg || 0)), 0);
  const totalSkladSomSold = sortedSklad.reduce((s, r) => s + Math.abs(Number(r.kg || 0)) * Number(r.pricePerKg || 0), 0);

  const chBadge = (ch) => {
    const colors = { naqd: ['#e8f5e9','#15803d'], bank: ['#e3f2fd','#0a4a8c'], click: ['#f3e5f5','#4a148c'], nasiya: ['#ffebee','#dc2626'], avans: ['#fff8e1','#d97706'] };
    const [bg, fg] = colors[ch] || ['#f5f5f5', '#555'];
    return <span style={{ background: bg, color: fg, padding: '3px 8px', borderRadius: 12, fontSize: 11, fontWeight: 'bold', border: `1px solid ${fg}44` }}>{(ch || '').toUpperCase()}</span>;
  };

  // ── Bugungi jurnal ────────────────────────────────────────────────────────────
  const today = toDay();
  const jSkladNasiya = (skladRows || [])
    .filter(r => r.date === today && r.type === 'chiqim' && r.channel === 'nasiya')
    .map(r => ({
      ...r, _ch: 'nasiya_sklad', _nasiyaAmt: r.amount, amount: 0,
      desc: `Sklad nasiya: ${r.customer} (${Math.abs(r.kg)} kg × ${fmt(r.pricePerKg)} so'm/kg)`,
      sourceType: 'sklad_nasiya',
    }));

  const journalRows = [
    ...cashRows.map(r => ({ ...r, _ch: 'naqd' })),
    ...bankRows.map(r => ({ ...r, _ch: 'bank' })),
    ...clickRows.map(r => ({ ...r, _ch: 'click' })),
    ...jSkladNasiya,
  ].filter(r => r.date === today).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  // Kanallararo o'tkazma (↔️) kunlik kirim/chiqim summasiga sanalmaydi
  // (jurnal ro'yxatida ko'rinaveradi).
  // O'tkazma yozuvi: yangi yozuvlarda `transfer: true` bayrog'i bor, eskilarida
  // faqat izoh boshidagi belgi (shuning uchun ikkalasi ham tekshiriladi).
  const _isTransferRow = isTransferRow;
  const todayIn  = journalRows.filter(r => !_isTransferRow(r) && Number(r.amount) > 0).reduce((s, r) => s + Number(r.amount), 0);
  const todayOut = journalRows.filter(r => !_isTransferRow(r) && Number(r.amount) < 0).reduce((s, r) => s + Number(r.amount), 0);

  // ── Tablar ────────────────────────────────────────────────────────────────────
  const TABS = {
    kirim:  { color: '#15803d', bg: '#f6fbf7', label: '➕ Kirim' },
    chiqim: { color: '#dc2626', bg: '#fdf7f7', label: '➖ Chiqim' },
    sotuv:  { color: '#92400e', bg: '#fdfaf5', label: '🏗 Sotish (kg)' },
    // Xarajat hisoboti — faqat admin ko'radi (boshliq nazorati)
    ...(isAdmin ? { xarajat: { color: '#0f766e', bg: '#f4fbfa', label: '📊 Xarajatlar' } } : {}),
  };
  const activeTab = TABS[tab] || TABS.kirim;

  return (
    <div style={{ fontFamily: 'inherit', fontSize: 13, paddingBottom: 30 }}>
      <Toast msg={toast} onHide={() => setToast('')} />

      {/* ── BALANSLAR ── */}
      <div style={{
        display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14,
        paddingBottom: 14, borderBottom: '1px solid #e2e8f0',
      }}>
        {[
          { label: '💵 Naqd',  val: totalCashBalance,  color: '#0b5cad', bg: '#fff' },
          { label: '🏦 Bank',  val: totalBankBalance,  color: '#15803d', bg: '#fff' },
          { label: '📱 Click', val: totalClickBalance, color: '#7c3aed', bg: '#fff' },
          { label: '🏗 Sklad', val: totalSkladKg, color: '#92400e', bg: '#fff', unit: 'kg' },
        ].map(c => (
          <div key={c.label} style={{ flex: 1, minWidth: 140, padding: '10px 14px', background: c.bg, border: '1px solid #e2e8f0', borderTop: `3px solid ${c.color}`, borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{c.label} qoldig'i</div>
            <div style={{ fontSize: 18, fontWeight: 'bold', color: c.val < 0 ? '#dc2626' : c.color, fontFamily: 'monospace', marginTop: 2 }}>
              {fmt(c.val)} {c.unit || 'so\'m'}
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minWidth: 140 }}>
          <div style={{ fontSize: 11, color: '#666', marginBottom: 3 }}>Kassir:</div>
          <select value={currentWorker} onChange={e => setCurrentWorker(e.target.value)}
            style={{ padding: '7px 9px', fontSize: 13, border: '1px solid #cbd5e1', borderRadius: 8, fontWeight: 600, color: '#0b5cad', background: '#fff' }}>
            <option value="">— tanlang —</option>
            {(workers || []).map(w => <option key={w.id} value={w.name}>{w.name}</option>)}
          </select>
        </div>
      </div>

      {/* ── 3 ASOSIY TAB ── */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 14, padding: 4, background: '#f1f5f9', borderRadius: 12 }}>
        {Object.entries(TABS).map(([v, t]) => (
          <button key={v} onClick={() => setTab(v)} style={{
            flex: 1, padding: '11px 8px', cursor: 'pointer', fontSize: 14, fontWeight: 600,
            borderRadius: 9, border: 'none',
            background: tab === v ? t.color : 'transparent', color: tab === v ? '#fff' : '#475569',
            boxShadow: tab === v ? `0 4px 12px ${t.color}40` : 'none', transition: 'all 0.15s',
          }}>{t.label}</button>
        ))}
      </div>

      {/* ── FORMA ── */}
      <div style={{ background: activeTab.bg, border: '1px solid #e2e8f0', borderLeft: `4px solid ${activeTab.color}`, borderRadius: 12, padding: '18px 20px', marginBottom: 18 }}>

        {/* ─ KIRIM ─ */}
        {tab === 'kirim' && (
          <form onSubmit={submitKirim}>
            <FRow>
              <Field label="Mijoz (ixtiyoriy)">
                <CustomerSelect value={kirim.customer} onChange={v => setKirim({ ...kirim, customer: v })}
                  placeholder="Mijoz (izlash...)" accentColor="#15803d" />
              </Field>
            </FRow>
            <CustStateBar state={custState(kirim.customer)} name={kirim.customer} />
            <FRow>
              <Field label="Summa *">
                <MoneyInput value={kirim.amount} onChange={e => setKirim({ ...kirim, amount: e.target.value })}
                  placeholder="0" style={{ ...inp, width: 160 }} required />
                {kirim.customer && custDebt > 0 && Number(kirim.amount) > 0 && (
                  <div style={{ fontSize: 11, color: '#555', marginTop: 3 }}>
                    {Number(kirim.amount) >= custDebt
                      ? <span style={{ color: '#15803d' }}>✓ Qarz to'liq yopiladi, {fmt(Number(kirim.amount) - custDebt)} so'm avansga</span>
                      : <span style={{ color: '#d97706' }}>Qarzdan {fmt(kirim.amount)} yopiladi, {fmt(custDebt - Number(kirim.amount))} qoladi</span>
                    }
                  </div>
                )}
              </Field>
              <Field label="Izoh">
                <input value={kirim.note} onChange={e => setKirim({ ...kirim, note: e.target.value })}
                  placeholder="To'lov sababi yoki qayerdan..." style={{ ...inp, width: 260 }} />
              </Field>
            </FRow>
            <Field label="Kanal"><ChanBtns value={kirim.channel} onChange={v => setKirim({ ...kirim, channel: v })} /></Field>
            <SaveBtn color="#15803d" label="✓ Kirim qilish" />
          </form>
        )}

        {/* ─ CHIQIM ─ */}
        {tab === 'chiqim' && (
          <form onSubmit={submitChiqim}>
            <div style={{ marginBottom: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 'bold', color: chiqim.isTransfer ? '#6a1b9a' : '#555' }}>
                <input type="checkbox" checked={chiqim.isTransfer} onChange={e => setChiqim({ ...chiqim, isTransfer: e.target.checked })} />
                ↔️ Kanallar orasida o'tkazma
              </label>
            </div>
            {chiqim.isTransfer ? (
              <Field label="Yo'nalish">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  {TRANSFERS.map(o => (
                    <button key={o.v} type="button" onClick={() => setChiqim({ ...chiqim, tDir: o.v })} style={{
                      padding: '7px 12px', cursor: 'pointer', borderRadius: 6, fontWeight: 'bold', fontSize: 12,
                      border: `2px solid ${chiqim.tDir === o.v ? '#6a1b9a' : '#ddd'}`,
                      background: chiqim.tDir === o.v ? '#6a1b9a' : '#f9f9f9',
                      color: chiqim.tDir === o.v ? '#fff' : '#444',
                    }}>{o.label}</button>
                  ))}
                </div>
              </Field>
            ) : (
              <Field label="Chiqim kanali">
                <ChanBtns value={chiqim.channel} onChange={v => setChiqim({ ...chiqim, channel: v })} />
              </Field>
            )}
            {!chiqim.isTransfer && (
              <FRow>
                <Field label="Mijoz / xarajat guruhi (ixtiyoriy)">
                  <CustomerSelect value={chiqim.customer} onChange={v => setChiqim({ ...chiqim, customer: v })}
                    placeholder="Kimga / qaysi guruhga? (masalan: Ishxona xarajatlari)" accentColor="#dc2626" />
                </Field>
                {/* Guruh tanlangach — xarajat TURI maydoni ochiladi. Har bir mayda
                    xarajatni alohida mijoz qilib saqlash o'rniga, shu yerda
                    turkumlanadi (moyka, taksi, remont...). Keyin admin tur bo'yicha
                    filtrlaydi. */}
                {chiqim.customer.trim() && (
                  <Field label="Xarajat turi (ixtiyoriy)">
                    <ExpenseTypeSelect
                      group={chiqim.customer}
                      value={chiqim.expenseType}
                      onChange={v => setChiqim({ ...chiqim, expenseType: v })}
                    />
                  </Field>
                )}
              </FRow>
            )}
            {/* Chiqimda ham holat ko'rinsin: mijozga pul qaytarilayotganda
                yoki avans berilayotganda uning qarzi bor-yo'qligi bilinsin. */}
            {!chiqim.isTransfer && <CustStateBar state={custState(chiqim.customer)} name={chiqim.customer} />}
            <FRow>
              <Field label="Izoh">
                <input value={chiqim.note} onChange={e => setChiqim({ ...chiqim, note: e.target.value })}
                  placeholder="Nima uchun chiqim (masalan: taksi, ovqat, tamirlash...)"
                  style={{ ...inp, width: 300 }} />
              </Field>
              <Field label="Summa *">
                <MoneyInput value={chiqim.amount} onChange={e => setChiqim({ ...chiqim, amount: e.target.value })}
                  placeholder="0" style={{ ...inp, width: 150 }} required />
              </Field>
            </FRow>
            <SaveBtn color="#dc2626" label="✓ Chiqim yozish" />
          </form>
        )}

        {/* ─ SOTISH (kg) ─ */}
        {tab === 'sotuv' && (
          <form onSubmit={submitSklad}>
            <div style={{ marginBottom: 10, padding: '8px 14px', background: '#fff', borderRadius: 6, border: '1px solid #bcaaa4', fontSize: 13 }}>
              <div style={{ marginBottom: 4 }}>
                🏗 Jami sklad qoldig'i:
                <b style={{ color: totalSkladKg < 0 ? '#dc2626' : '#4e342e', fontFamily: 'monospace', fontSize: 16, marginLeft: 6 }}>{fmt(totalSkladKg)} kg</b>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {cementTypes.map(t => {
                  const kgVal = skladKgByType[t] || 0;
                  return (
                    <span key={t} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, border: `1px solid ${kgVal > 0 ? '#4e342e' : '#ddd'}`, background: kgVal > 0 ? '#efebe9' : '#f9f9f9', color: kgVal > 0 ? '#4e342e' : '#bbb', fontFamily: 'monospace', fontWeight: kgVal > 0 ? 'bold' : 'normal' }}>
                      {t}: {fmt(kgVal)} kg
                    </span>
                  );
                })}
                {/* Turi belgilanmagan qoldiq — turlar yig'indisi jamiga to'g'ri
                    kelmasa, farq shu yerda ko'rinadi (aks holda yashirin qolardi) */}
                {Math.abs(skladKgUntyped) > 0.001 && (
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, border: '1px solid #d97706', background: '#fff3e0', color: '#d97706', fontFamily: 'monospace', fontWeight: 'bold' }}>
                    ⚠ Turi belgilanmagan: {fmt(skladKgUntyped)} kg
                  </span>
                )}
              </div>
            </div>
            <FRow>
              <Field label="Mijoz *">
                <CustomerSelect value={sklad.customer} onChange={v => setSklad({ ...sklad, customer: v })}
                  placeholder="Mijoz (izlash...)" accentColor="#4e342e" />
              </Field>
              <Field label="Sement turi *">
                <select value={sklad.cementType} onChange={e => setSklad({ ...sklad, cementType: e.target.value })}
                  style={{ ...inp, width: 160, color: sklad.cementType ? '#4a148c' : '#999', fontWeight: sklad.cementType ? 'bold' : 'normal' }} required>
                  <option value="">— tanlang —</option>
                  {cementTypes.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="Kilogram *">
                <input type="number" step="0.01" value={sklad.kg} onChange={e => setSklad({ ...sklad, kg: e.target.value })}
                  placeholder="0" style={{ ...inp, width: 120 }} required />
              </Field>
              <Field label="1 kg narxi *">
                <MoneyInput value={sklad.pricePerKg} onChange={e => setSklad({ ...sklad, pricePerKg: e.target.value })}
                  placeholder="0" style={{ ...inp, width: 140 }} required />
              </Field>
            </FRow>
            {/* Chakana sotuvda ham holat: "qarzim yo'q" deb yuk olib
                ketilmasin — kassir joriy qoldiqni ko'rib tursin. */}
            <CustStateBar state={custState(sklad.customer)} name={sklad.customer} />
            {sklad.kg && sklad.pricePerKg && (
              <div style={{ marginBottom: 10, padding: '8px 14px', background: '#fff', borderRadius: 6, border: '1px solid #bcaaa4', fontSize: 14 }}>
                💰 Jami: <b style={{ color: '#4e342e', fontSize: 16 }}>{fmt(Number(sklad.kg) * Number(sklad.pricePerKg))} so'm</b>
                <span style={{ fontSize: 11, color: '#888', marginLeft: 12 }}>Qoldiq: {fmt(totalSkladKg - Number(sklad.kg || 0))} kg</span>
              </div>
            )}
            <FRow>
              <Field label="Izoh">
                <input value={sklad.note} onChange={e => setSklad({ ...sklad, note: e.target.value })}
                  placeholder="Ixtiyoriy" style={{ ...inp, width: 260 }} />
              </Field>
            </FRow>
            <Field label="To'lov turi">
              {/* "Avansdan" qo'shildi: ilgari chakana sotuvda mijozning
                  avansidan yechish imkoni umuman yo'q edi — avansi bor
                  mijozga sement sotilsa ham qarz yozishdan boshqa yo'l
                  yo'q edi va avans o'z holicha qolib ketardi. */}
              <ChanBtns value={sklad.channel} onChange={v => setSklad({ ...sklad, channel: v })} extra={[
                { v: 'nasiya', icon: '⚠️', label: 'Nasiya', color: '#dc2626' },
                { v: 'avans',  icon: '🅰️', label: 'Avansdan', color: '#00838f' },
              ]} />
            </Field>
            {sklad.customer && sklad.channel === 'avans' && (
              <div style={{ fontSize: 12, marginTop: -4, marginBottom: 6, color: skladCustAdv > 0 ? '#00695c' : '#dc2626' }}>
                Mavjud avans: <b>{fmt(skladCustAdv)} so'm</b>
                {skladCustAdv <= 0 && " — yetmaydi, qolgani qarzga yoziladi"}
              </div>
            )}
            <SaveBtn color="#4e342e" label="✓ Sotish (Chek chiqadi)" />
          </form>
        )}

        {/* ─ XARAJAT HISOBOTI (faqat admin) ─ */}
        {tab === 'xarajat' && isAdmin && (
          <ExpenseReport cashRows={cashRows} bankRows={bankRows} clickRows={clickRows} />
        )}
      </div>

      {/* ── SKLAD SAVDO TARIXI (kg) — xarajat hisobotida keraksiz ── */}
      {tab !== 'xarajat' && (
      <div style={{ marginBottom: 20, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontWeight: 'bold', fontSize: 14, color: '#4e342e' }}>🏗 Sklad savdo tarixi (kg)</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input placeholder="🔍 Mijoz yoki izoh..." value={skladSearch}
              onChange={e => setSkladSearch(e.target.value)} style={{ ...inp, width: 220 }} />
            <ExcelExport
              filename="Sklad_savdo_tarixi"
              sheetName="Sklad"
              title="Sklad savdo tarixi (kg)"
              columns={[
                { header: 'Sana',       value: r => r.date },
                { header: 'Mijoz',      value: r => r.customer },
                { header: 'Tur',        value: r => r.cementType || '' },
                { header: 'Kg',         value: r => Math.abs(Number(r.kg || 0)) },
                { header: 'Narx/kg',    value: r => Number(r.pricePerKg || 0) },
                { header: 'Jami summa', value: r => Math.abs(Number(r.kg || 0)) * Number(r.pricePerKg || 0) },
                { header: "To'lov",     value: r => r.channel || '' },
                { header: 'Izoh',       value: r => r.note || '' },
                { header: 'Xodim',      value: r => r.worker || '' },
              ]}
              rows={filteredSklad}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div style={{ padding: '6px 14px', background: '#efebe9', borderRadius: 6, fontSize: 12 }}>
            🏗 Qoldiq: <b style={{ color: totalSkladKg < 0 ? '#dc2626' : '#4e342e' }}>{fmt(totalSkladKg)} kg</b>
          </div>
          <div style={{ padding: '6px 14px', background: '#e3f2fd', borderRadius: 6, fontSize: 12 }}>
            📦 Jami sotilgan: <b>{fmt(totalSkladKgSold)} kg · {fmt(totalSkladSomSold)} so'm</b>
          </div>
        </div>

        <DateRangeFilter value={skladRange} onChange={setSkladRange} color="#4e342e" />

        {filteredSklad.length === 0 ? (
          <p style={{ color: '#aaa', fontStyle: 'italic' }}>Sklad savdo topilmadi.</p>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 30 }}>#</th>
                    <th style={{ width: 90 }}>Sana</th>
                    <th>Mijoz</th>
                    <th style={{ width: 110 }}>Tur</th>
                    <th>Izoh</th>
                    <th style={{ width: 90 }}>To'lov</th>
                    <th style={{ textAlign: 'right', width: 80 }}>Kg</th>
                    <th style={{ textAlign: 'right', width: 100 }}>Narx/kg</th>
                    <th style={{ textAlign: 'right', width: 130 }}>Jami</th>
                    <th style={{ width: 70, textAlign: 'center' }}>Xodim</th>
                    <th style={{ width: 90, textAlign: 'center' }}>Amal</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedSklad.map((r, i) => (
                    <tr key={r.id}
                      ref={isFocused(r.id) ? focusRef : null}
                      style={isFocused(r.id) ? FOCUS_STYLE : { background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                      <td style={{ color: '#888', textAlign: 'center', fontSize: 11 }}>{(skladPage - 1) * SK_PAGE + i + 1}</td>
                      <td style={{ fontSize: 12, color: '#555' }}>{r.date}</td>
                      <td>
                        <div onClick={() => setCard(r.customer)} title="Mijoz kartochkasi"
                          style={{ fontWeight: 'bold', color: '#0b5cad', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }}>
                          {r.customer}
                        </div>
                      </td>
                      <td style={{ fontSize: 11, color: '#4a148c', fontWeight: 'bold', whiteSpace: 'nowrap' }}>{r.cementType || '—'}</td>
                      <td style={{ fontSize: 12, color: '#555', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.note || '—'}</td>
                      <td>{chBadge(r.channel)}</td>
                      <td style={{ textAlign: 'right', fontWeight: 'bold', fontFamily: 'monospace' }}>{fmt(Math.abs(Number(r.kg || 0)))}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#555' }}>{fmt(r.pricePerKg)}</td>
                      <td style={{ textAlign: 'right', fontWeight: 'bold', fontFamily: 'monospace', fontSize: 14, color: '#333' }}>
                        {fmt(Math.abs(Number(r.kg || 0)) * Number(r.pricePerKg || 0))}
                      </td>
                      <td style={{ textAlign: 'center', fontSize: 11, color: '#888' }}>{r.worker || '—'}</td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <button onClick={() => printSkladChek(r)} title="Chek chiqarish"
                          style={{ cursor: 'pointer', background: '#e3f2fd', border: '1px solid #1976d2', color: '#0b5cad', borderRadius: 3, padding: '2px 6px', marginRight: 3, fontSize: 13 }}>🧾</button>
                        <button onClick={() => setEditSkladRow(r)} title="Tahrirlash"
                          style={{ cursor: 'pointer', background: '#fff8e1', border: '1px solid #f9a825', color: '#d97706', borderRadius: 3, padding: '2px 6px', marginRight: 3, fontSize: 13 }}>✏️</button>
                        <button onClick={() => { if (window.confirm("O'chirasizmi? Bog'liq to'lov yozuvlari ham o'chadi.")) deleteSkladSotuv(r.id); }}
                          style={{ cursor: 'pointer', background: 'none', border: 'none', color: '#dc2626', fontSize: 13 }}>✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginator total={filteredSklad.length} page={skladPage} setPage={setSkladPage} pageSize={SK_PAGE} />
          </>
        )}
      </div>
      )}

      {/* ── BUGUNGI JURNAL — xarajat hisobotida keraksiz ── */}
      {tab !== 'xarajat' && (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 'bold', fontSize: 14, color: '#0b5cad' }}>📋 Bugungi kassa operatsiyalari ({journalRows.length} ta)</span>
          <span style={{ color: '#15803d', fontWeight: 'bold', fontSize: 12 }}>+{fmt(todayIn)}</span>
          <span style={{ color: '#dc2626', fontWeight: 'bold', fontSize: 12 }}>{fmt(todayOut)}</span>
          <span style={{ color: '#555', fontSize: 12 }}>= <b>{fmt(todayIn + todayOut)}</b> so'm sof</span>
          <ExcelExport
            filename={`Jurnal_${today.replace(/\./g, '-')}`}
            sheetName="Jurnal"
            title={`Bugungi jurnal — ${today}`}
            columns={[
              { header: 'Vaqt',       value: r => timeStr(r.createdAt) },
              { header: 'Kanal',      value: r => r._ch || '' },
              { header: 'Operatsiya', value: r => OP_LABELS[r.sourceType] || (Number(r.amount) > 0 ? 'Kirim' : 'Chiqim') },
              { header: 'Mijoz',      value: r => r.customer || '' },
              { header: 'Izoh',       value: r => r.desc || r.note || '' },
              { header: 'Summa',      value: r => r._ch === 'nasiya_sklad' ? r._nasiyaAmt : Number(r.amount || 0) },
              { header: 'Xodim',      value: r => r.worker || '' },
            ]}
            rows={journalRows}
          />
        </div>

        {journalRows.length === 0 ? (
          <p style={{ color: '#aaa', fontStyle: 'italic' }}>Bugun hali operatsiya yo'q.</p>
        ) : (
          <table className="data-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ width: 50 }}>Vaqt</th>
                <th style={{ width: 60 }}>Kanal</th>
                <th style={{ width: 130 }}>Operatsiya</th>
                <th style={{ width: 120 }}>Mijoz</th>
                <th>Izoh</th>
                <th style={{ textAlign: 'right', width: 130 }}>Summa</th>
                <th style={{ width: 80 }}>Xodim</th>
                <th style={{ width: 40 }}></th>
              </tr>
            </thead>
            <tbody>
              {journalRows.map((r, i) => {
                const amt = Number(r.amount || 0);
                const isNasiyaSklad = r._ch === 'nasiya_sklad';
                const ch = isNasiyaSklad
                  ? { icon: '⚠️', label: 'Nasiya', color: '#dc2626' }
                  : CH.find(c => c.v === r._ch);
                const opLabel = OP_LABELS[r.sourceType] || (amt > 0 ? '➕ Kirim' : '➖ Chiqim');
                return (
                  <tr key={r.id || i} style={{
                    background: isNasiyaSklad ? '#fff8e1' : (i % 2 === 0 ? '#fff' : '#f9f9f9'),
                    borderLeft: isNasiyaSklad ? '3px solid #f9a825' : undefined,
                  }}>
                    <td style={{ fontSize: 11, color: '#888', fontFamily: 'monospace' }}>{timeStr(r.createdAt)}</td>
                    <td style={{ fontSize: 11, color: ch?.color || '#555' }}>{ch?.icon} {ch?.label || r._ch}</td>
                    <td style={{ fontWeight: 'bold', color: '#0b5cad', fontSize: 12 }}>{opLabel}</td>
                    <td>
                      {r.customer
                        ? <span onClick={() => setCard(r.customer)} title="Mijoz kartochkasi"
                            style={{ fontWeight: 'bold', color: '#0b5cad', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted', fontSize: 12 }}>
                            {r.customer}
                          </span>
                        : <span style={{ color: '#ccc', fontSize: 11 }}>—</span>
                      }
                    </td>
                    <td style={{ fontSize: 12, color: '#555', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.desc || r.note || '—'}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 'bold', fontSize: 14 }}>
                      {isNasiyaSklad
                        ? <span style={{ color: '#d97706' }}>{fmt(r._nasiyaAmt)} <span style={{ fontSize: 10, background: '#ffe0b2', color: '#d97706', borderRadius: 4, padding: '1px 5px' }}>NASIYA</span></span>
                        : <span style={{ color: amt >= 0 ? '#15803d' : '#dc2626' }}>{amt >= 0 ? '+' : ''}{fmt(amt)}</span>
                      }
                    </td>
                    <td style={{ fontSize: 11, color: '#888' }}>{r.worker || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.sourceType === 'sale' && (() => {
                        const sale = (salesRows || []).find(s => s.id === r.sourceId);
                        if (!sale) return null;
                        return (
                          <button type="button" onClick={() => {
                            const q = customerSummary(sale.customer, data).qolganQarz;
                            printSaleReceipt(sale, { appName: appSettings?.appName || 'SEMENT', phone: appSettings?.companyPhone || '', address: appSettings?.companyAddress || '', qolganQarz: q });
                          }}
                            style={{ padding: '2px 6px', background: '#0b5cad', color: '#fff', border: 'none', borderRadius: 3, cursor: 'pointer', fontSize: 11, marginRight: 3 }}>
                            🧾
                          </button>
                        );
                      })()}
                      {!isNasiyaSklad && (
                        <button type="button" onClick={() => setEditRow({ row: r, channel: r._ch })}
                          title="Tahrirlash"
                          style={{ padding: '2px 6px', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: 3, cursor: 'pointer', fontSize: 11 }}>
                          ✏️
                        </button>
                      )}
                      {/* O'chirish: o'tkazma bo'lsa JUFTLIGI bilan (aks holda
                          pul yo'qdan paydo bo'ladi), qo'lda yozuv bo'lsa
                          o'zi. Avtomatik yozuvlar manba bo'limidan o'chadi. */}
                      {!isNasiyaSklad && r.transferId && (
                        <button type="button" onClick={() => handleDelTransfer(r)}
                          title="O'tkazmani bekor qilish (juftligi bilan)"
                          style={{ padding: '2px 6px', background: '#ffebee', border: '1px solid #ef9a9a', color: '#dc2626', borderRadius: 3, cursor: 'pointer', fontSize: 11, marginLeft: 3 }}>
                          🗑
                        </button>
                      )}
                      {!isNasiyaSklad && !r.transferId && !r.auto && (
                        <button type="button" onClick={() => handleDelRow(r)}
                          title="O'chirish"
                          style={{ padding: '2px 6px', background: '#ffebee', border: '1px solid #ef9a9a', color: '#dc2626', borderRadius: 3, cursor: 'pointer', fontSize: 11, marginLeft: 3 }}>
                          🗑
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              <tr style={{ background: '#fffde7', fontWeight: 'bold', borderTop: '2px solid #fbc02d' }}>
                {/* Jurnal naqd + bank + click hammasini ko'rsatadi — yorliq
                    "(naqd)" degani xato edi, xodim faqat naqd deb o'ylardi. */}
                <td colSpan={5} style={{ textAlign: 'right', padding: '6px 8px' }}>BUGUNGI JAMI (naqd+bank+click):</td>
                <td style={{ textAlign: 'right', fontFamily: 'monospace', color: (todayIn + todayOut) >= 0 ? '#15803d' : '#dc2626', fontSize: 14 }}>
                  {(todayIn + todayOut) >= 0 ? '+' : ''}{fmt(todayIn + todayOut)}
                </td>
                <td colSpan={2}></td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      )}

      {notifyRow && <NotifyModal name={notifyRow.name} phone={notifyRow.phone} defaultText={notifyRow.text} onClose={() => setNotifyRow(null)} />}
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
      {editRow && <EditModal row={editRow.row} channel={editRow.channel} onSave={saveEdit} onClose={() => setEditRow(null)} />}

      {/* Tahrirlash xabari confirm */}
      {notifyConfirm && (
        <div onClick={() => setNotifyConfirm(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 9500, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 8, padding: 24, maxWidth: 360, width: '90%', boxShadow: '0 8px 32px rgba(0,0,0,0.25)', fontFamily: 'inherit' }}>
            <div style={{ fontWeight: 'bold', fontSize: 15, marginBottom: 10, color: '#283593' }}>📨 Xabar yuborilsinmi?</div>
            <div style={{ fontSize: 13, color: '#555', marginBottom: 18, lineHeight: 1.6 }}>
              <b>{notifyConfirm.customer}</b> ga tahrirlangan to'lov ma'lumoti yuborilsinmi?
              <br />
              <span style={{ color: '#0b5cad', fontWeight: 'bold' }}>{fmt(notifyConfirm.amount)} so'm</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => {
                api.notifyCustomerPayment(notifyConfirm.customer, notifyConfirm.amount, notifyConfirm.channel, null, true)
                  .catch(() => {});
                setNotifyConfirm(null);
                showToast('Xabar yuborildi');
              }} style={{ flex: 1, padding: '9px 0', background: '#0b5cad', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 'bold', cursor: 'pointer', fontSize: 13 }}>
                ✓ Ha, yuborish
              </button>
              <button onClick={() => setNotifyConfirm(null)} style={{ flex: 1, padding: '9px 0', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}>
                Yo'q
              </button>
            </div>
          </div>
        </div>
      )}
      {editSkladRow && (
        <SkladEditModal
          row={editSkladRow}
          onSave={(fields) => { updateSkladRow(editSkladRow.id, fields); setEditSkladRow(null); showToast('Saqlandi'); }}
          onClose={() => setEditSkladRow(null)}
        />
      )}
    </div>
  );
}

// ── EditModal (kassa yozuvi) ──────────────────────────────────────────────────
function EditModal({ row, channel, onSave, onClose }) {
  // O'tkazma ikkita yozuvdan iborat (manbadan chiqim + maqsadga kirim).
  // Bittasining summasini o'zgartirish muvozanatni buzadi, shuning uchun
  // ular ham avtomatik yozuvlar kabi faqat izoh darajasida tahrirlanadi.
  const isTransfer = isTransferRow(row);
  const isAuto = row.auto === true || isTransfer;
  const [desc,   setDesc]   = useState(row.desc || row.note || '');
  const [amount, setAmount] = useState(String(Math.abs(Number(row.amount || 0))));

  const handleSave = (e) => {
    e.preventDefault();
    const fields = { desc };
    if (!isAuto) {
      // Maydonga manfiy son yozilsa `sign * (-500)` ishorani TESKARI qilardi:
      // chiqim kirimga aylanib, kassa qoldig'i ikki barobar xato bo'lardi.
      // Yaroqsiz qiymat esa NaN berib, butun balansni "NaN" ga aylantirardi.
      const abs = parseNum(amount);
      if (!(abs > 0)) { alert("Summa 0 dan katta bo'lishi kerak."); return; }
      const sign = Number(row.amount) >= 0 ? 1 : -1;
      fields.amount = sign * abs;
    }
    onSave(fields);
  };

  const chColor = { naqd: '#0b5cad', bank: '#15803d', click: '#7c3aed' }[channel] || '#333';
  const isOut = Number(row.amount) < 0;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 420, fontFamily: 'inherit', boxShadow: '0 20px 50px rgba(15,23,42,0.3)' }}>
        <div style={{ background: chColor, color: '#fff', padding: '13px 18px', borderRadius: '14px 14px 0 0', fontWeight: 600, display: 'flex', justifyContent: 'space-between' }}>
          <span>✏️ Tahrirlash — {channel?.toUpperCase()}</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 18 }}>✕</button>
        </div>
        <form onSubmit={handleSave} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, color: '#888' }}>
            {row.date} · {isOut ? 'Chiqim' : 'Kirim'}
            {isAuto && (
              <span style={{ marginLeft: 8, background: '#fff3e0', color: '#d97706', padding: '2px 8px', borderRadius: 10, fontSize: 11 }}>
                {isTransfer
                  ? "o'tkazma — juftlik muvozanati buzilmasligi uchun faqat izoh tahrir qilinadi"
                  : 'avtomatik yozuv — faqat izoh tahrir qilinadi'}
              </span>
            )}
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 'bold', color: '#555', display: 'block', marginBottom: 4 }}>Izoh *</label>
            <input value={desc} onChange={e => setDesc(e.target.value)}
              style={{ ...inpS, width: '100%', boxSizing: 'border-box' }}
              placeholder="Izoh yozing..." required />
          </div>
          {!isAuto && (
            <div>
              <label style={{ fontSize: 11, fontWeight: 'bold', color: '#555', display: 'block', marginBottom: 4 }}>Summa (mutlaq qiymat) *</label>
              <MoneyInput min="0" step="any" value={amount} onChange={e => setAmount(e.target.value)}
                style={{ ...inpS, width: 180 }} required />
              <div style={{ fontSize: 11, color: '#888', marginTop: 3 }}>Manfiy/musbat belgi avtomatik saqlanadi</div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid #cbd5e1', borderRadius: 8, cursor: 'pointer', background: '#fff' }}>Bekor</button>
            <button type="submit" style={{ padding: '8px 24px', background: chColor, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}>✓ Saqlash</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── SkladEditModal ─────────────────────────────────────────────────────────────
function SkladEditModal({ row, onSave, onClose }) {
  const kgAbs = Math.abs(Number(row.kg || 0));
  const [customer, setCustomer] = useState(row.customer || '');
  const [note,     setNote]     = useState(row.note || '');

  const handleSave = (e) => {
    e.preventDefault();
    onSave({ customer, note });
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 420, fontFamily: 'inherit', boxShadow: '0 20px 50px rgba(15,23,42,0.3)' }}>
        <div style={{ background: '#4e342e', color: '#fff', padding: '13px 18px', borderRadius: '14px 14px 0 0', fontWeight: 600, display: 'flex', justifyContent: 'space-between' }}>
          <span>✏️ Sklad sotuv tahrirlash</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 18 }}>✕</button>
        </div>
        <form onSubmit={handleSave} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, color: '#888' }}>
            {row.date} · {kgAbs} kg · {fmt(kgAbs * Number(row.pricePerKg || 0))} so'm · {(row.channel || '').toUpperCase()}
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 'bold', color: '#555', display: 'block', marginBottom: 4 }}>Mijoz *</label>
            <input value={customer} onChange={e => setCustomer(e.target.value)}
              style={{ ...inpS, width: '100%', boxSizing: 'border-box' }} required />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 'bold', color: '#555', display: 'block', marginBottom: 4 }}>Izoh</label>
            <input value={note} onChange={e => setNote(e.target.value)}
              style={{ ...inpS, width: '100%', boxSizing: 'border-box' }} placeholder="Ixtiyoriy" />
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" onClick={onClose} style={{ padding: '8px 20px', border: '1px solid #cbd5e1', borderRadius: 8, cursor: 'pointer', background: '#fff' }}>Bekor</button>
            <button type="submit" style={{ padding: '8px 24px', background: '#92400e', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}>✓ Saqlash</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const inpS = { padding: '8px 11px', fontSize: 13, border: '1px solid #cbd5e1', borderRadius: 8, fontFamily: 'inherit', background: '#fff' };
