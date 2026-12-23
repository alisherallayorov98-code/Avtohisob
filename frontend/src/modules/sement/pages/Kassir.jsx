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
import ExcelExport from '../components/ExcelExport';
import CustomerCard from '../components/CustomerCard';
import DateRangeFilter from '../components/DateRangeFilter';
import Paginator from '../components/Paginator';
import Modal from '../components/Modal';
import { filterByRange } from '../lib/dateRange';
import { isTransferRow } from '../lib/transferRow';
import { useFocusRow } from '../lib/useFocusRow';

const fmt   = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const toDay = () => new Date().toLocaleDateString('ru-RU');
const timeStr = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const CH = [
  { v: 'naqd',  label: 'Naqd' },
  { v: 'bank',  label: 'Bank' },
  { v: 'click', label: 'Click' },
];
const CH_NAME = { naqd: 'Naqd', bank: 'Bank', click: 'Click', nasiya: 'Qarzga', nasiya_sklad: 'Qarzga', avans: 'Avansidan' };

// `label` yozuv izohiga saqlanadi (eski yozuvlar bilan bir xil), `t` — ekrandagi matn
const TRANSFERS = [
  { v: 'bank_to_naqd',  t: 'Bankdan naqdga',  label: '🏦→💵 Bank→Naqd',   from: 'bank',  to: 'naqd'  },
  { v: 'naqd_to_bank',  t: 'Naqddan bankka',  label: '💵→🏦 Naqd→Bank',   from: 'naqd',  to: 'bank'  },
  { v: 'click_to_naqd', t: 'Clickdan naqdga', label: '📱→💵 Click→Naqd',  from: 'click', to: 'naqd'  },
  { v: 'naqd_to_click', t: 'Naqddan clickka', label: '💵→📱 Naqd→Click',  from: 'naqd',  to: 'click' },
  { v: 'click_to_bank', t: 'Clickdan bankka', label: '📱→🏦 Click→Bank',  from: 'click', to: 'bank'  },
  { v: 'bank_to_click', t: 'Bankdan clickka', label: '🏦→📱 Bank→Click',  from: 'bank',  to: 'click' },
];

const OP_LABELS = {
  sale: 'Yuk sotuvi', sklad_sale: 'Kilolab sotuv', sklad_nasiya: 'Kilolab sotuv, qarzga',
  debt_payment: "Qarzini to'ladi", advance: 'Avans', salary: 'Oylik',
  supplier_payment: 'Zavodga', transfer: "Pul ko'chirish", recv: 'Sement olindi',
};
const opName = (r) => OP_LABELS[r.sourceType] || (isTransferRow(r) ? "Pul ko'chirish" : Number(r.amount) > 0 ? 'Kirim' : 'Chiqim');

function Toast({ msg, onHide }) {
  useEffect(() => {
    if (msg) { const t = setTimeout(onHide, 2500); return () => clearTimeout(t); }
  }, [msg, onHide]);
  return msg ? <div className="ks-t" role="status">{msg}</div> : null;
}

function ChanBtns({ value, onChange, extra = [] }) {
  return (
    <div className="chips">
      {[...CH, ...extra].map(c => <button key={c.v} type="button" className={value === c.v ? 'on' : ''} onClick={() => onChange(c.v)}>{c.label}</button>)}
    </div>
  );
}

// ── Mijozning joriy holati (qarz / avans) ────────────────────────────────────
// Kassirning eng muhim himoyasi: mijoz "qarzim yo'q" desa ham, ekranda
// haqiqiy raqam turadi. KIRIM, CHIQIM, SOTISH (kg) — uchalasida bir xil.
function CustStateBar({ state, name }) {
  if (!state) return null;
  const { debt, adv, balans } = state;
  return (
    <p className={`ks-s ${debt > 0 ? 'q' : ''}`}>
      {name}: {debt > 0 && <b>bizga {fmt(debt)} so'm qarz</b>}
      {debt > 0 && adv > 0 && ', '}
      {adv > 0 && <>puli bizda <b>{fmt(adv)} so'm</b></>}
      {debt > 0 && adv > 0 && <> (hisoblab chiqsak {balans < 0 ? `${fmt(-balans)} so'm qarz` : `${fmt(balans)} so'm puli bizda`})</>}
      {!(debt > 0) && !(adv > 0) && "qarzi yo'q"}
    </p>
  );
}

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
    addSkladSotuv, totalSkladKg, skladRows, updateSkladRow, deleteSkladSotuv, cancelPayment,
    cementTypes, skladKgByType, skladKgUntyped, currentUser, custRef,
    customers,
  } = data;
  const isAdmin = currentUser?.role === 'admin';

  // ── Tab holati ────────────────────────────────────────────────────────────────
  // Boshqa sahifadan ?tab=chiqim&mijoz=Ism bilan kelinsa — o'sha bo'lim, mijoz tanlangan holda ochiladi
  const [sp] = useSearchParams();
  // ?focus=id (manba oynasi) kilolab sotuvga tegishli bo'lsa — o'sha ro'yxat ochiladi
  const wantTab = sp.get('tab') || ((skladRows || []).some(r => String(r.id) === sp.get('focus')) ? 'sotuv' : null);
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
        addAdvanceRow(kirim.customer, res.leftover, `${kirim.note} (ortiqcha)`, kirim.channel, { group: res.group });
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
    setChiqim({ customer: '', amount: '', note: '', channel: 'naqd', isTransfer: chiqim.isTransfer, tDir: chiqim.tDir, expenseType: '' });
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

  // Mijozdan olingan pul: qarzi, avansi va kassasi birga qaytadi
  const isTaken = (r) => r.auto && (r.sourceType === 'debt_payment' || r.sourceType === 'advance');
  const handleCancelTaken = (r) => { if (cancelPayment({ row: r })) showToast('Pul bekor qilindi'); };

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

  const receiptOpts = (customer) => ({
    appName: appSettings?.appName || 'SEMENT', phone: appSettings?.companyPhone || '', address: appSettings?.companyAddress || '',
    qolganQarz: customerSummary(customer, data).qolganQarz,
  });

  const tr = tab === 'chiqim' && chiqim.isTransfer;
  const TABS = [
    ['kirim', 'Pul oldim'], ['chiqim', 'Pul berdim'], ['otkazma', "Pul ko'chirish"], ['sotuv', 'Kilolab sotish'],
    // Xarajat hisoboti — faqat admin ko'radi (boshliq nazorati)
    ...(isAdmin ? [['xarajat', 'Xarajatlar']] : []),
  ];
  const cur = tr ? 'otkazma' : tab;
  const openTab = (v) => {
    setTab(v === 'otkazma' ? 'chiqim' : v);
    if (v === 'otkazma' || v === 'chiqim') setChiqim(c => ({ ...c, isTransfer: v === 'otkazma' }));
  };
  const balOf = { naqd: totalCashBalance, bank: totalBankBalance, click: totalClickBalance };
  const kAmt = parseNum(kirim.amount);
  const skSum = parseNum(sklad.kg) * parseNum(sklad.pricePerKg);
  const who = (
    <label className="ks-w">Kim yozyapti
      <select value={currentWorker} onChange={e => setCurrentWorker(e.target.value)}>
        <option value="">Tanlang</option>
        {(workers || []).map(w => <option key={w.id} value={w.name}>{w.name}</option>)}
      </select>
    </label>
  );

  return (
    <div className="pg">
      <Toast msg={toast} onHide={() => setToast('')} />

      <div className="sh-has ks-b">
        {[['Naqd', totalCashBalance, "so'm"], ['Bank', totalBankBalance, "so'm"], ['Click', totalClickBalance, "so'm"], ['Ombordagi sement', totalSkladKg, 'kg']].map(([l, v, u]) => (
          <div key={l}><span>{l}</span><b className={v < 0 ? 'bad' : ''}>{fmt(v)} {u}</b></div>
        ))}
      </div>

      <div className="chips">
        {TABS.map(([k, l]) => <button key={k} className={cur === k ? 'on' : ''} onClick={() => openTab(k)}>{l}</button>)}
      </div>

      {/* ─ PUL OLDIM ─ */}
      {tab === 'kirim' && (
        <form className="pg-f" onSubmit={submitKirim}>
          <div className="ks-h"><h2>Pul oldim</h2>{who}</div>
          <div className="ld-p">
            <label className="c">Kimdan<CustomerSelect value={kirim.customer} onChange={v => setKirim({ ...kirim, customer: v })} placeholder="Mijoz ismi, bo'sh qolsa ham bo'ladi" width="100%" /></label>
            <label>Qancha<MoneyInput value={kirim.amount} onChange={e => setKirim({ ...kirim, amount: e.target.value })} placeholder="masalan 1 000 000" required /></label>
            <label className="c">Izoh<input value={kirim.note} onChange={e => setKirim({ ...kirim, note: e.target.value })} placeholder="yozmasa ham bo'ladi" /></label>
          </div>
          <CustStateBar state={custState(kirim.customer)} name={kirim.customer} />
          <ChanBtns value={kirim.channel} onChange={v => setKirim({ ...kirim, channel: v })} />
          <div className="pg-go">
            <button type="submit" className="btn">Pulni oldim</button>
            {kirim.customer && custDebt > 0 && kAmt > 0 && (
              <span>{kAmt < custDebt ? `Yana ${fmt(custDebt - kAmt)} so'm qarzi qoladi`
                : kAmt === custDebt ? "Qarzi to'liq yopiladi"
                : `Qarzi yopiladi, ortgan ${fmt(kAmt - custDebt)} so'm avans bo'lib turadi`}</span>
            )}
          </div>
        </form>
      )}

      {/* ─ PUL BERDIM / KO'CHIRISH ─ */}
      {tab === 'chiqim' && (
        <form className="pg-f" onSubmit={submitChiqim}>
          <div className="ks-h"><h2>{tr ? "Pul ko'chirish" : 'Pul berdim'}</h2>{who}</div>
          {tr && (
            <div className="chips">
              {TRANSFERS.map(o => <button key={o.v} type="button" className={chiqim.tDir === o.v ? 'on' : ''} onClick={() => setChiqim({ ...chiqim, tDir: o.v })}>{o.t}</button>)}
            </div>
          )}
          <div className="ld-p">
            {!tr && <label className="c">Kimga yoki nimaga<CustomerSelect value={chiqim.customer} onChange={v => setChiqim({ ...chiqim, customer: v })} placeholder="masalan Ishxona xarajatlari" width="100%" /></label>}
            {/* Guruh tanlangach xarajat TURI ochiladi: mayda xarajatlar alohida
                mijoz bo'lmaydi, shu yerda turkumlanadi (hisobot uchun). */}
            {!tr && chiqim.customer.trim() && (
              <label>Xarajat turi<ExpenseTypeSelect group={chiqim.customer} value={chiqim.expenseType} onChange={v => setChiqim({ ...chiqim, expenseType: v })} /></label>
            )}
            <label>Qancha<MoneyInput value={chiqim.amount} onChange={e => setChiqim({ ...chiqim, amount: e.target.value })} placeholder="masalan 200 000" required /></label>
            <label className="c">Izoh<input value={chiqim.note} onChange={e => setChiqim({ ...chiqim, note: e.target.value })} placeholder={tr ? "yozmasa ham bo'ladi" : 'masalan taksi, ovqat'} /></label>
          </div>
          {!tr && <CustStateBar state={custState(chiqim.customer)} name={chiqim.customer} />}
          {!tr && <ChanBtns value={chiqim.channel} onChange={v => setChiqim({ ...chiqim, channel: v })} />}
          <div className="pg-go">
            <button type="submit" className="btn">{tr ? "Ko'chirish" : 'Pulni berdim'}</button>
            {(() => {
              const from = tr ? TRANSFERS.find(o => o.v === chiqim.tDir)?.from : chiqim.channel;
              return <span>{CH_NAME[from]}da {fmt(balOf[from])} so'm bor</span>;
            })()}
          </div>
        </form>
      )}

      {/* ─ KILOLAB SOTISH ─ */}
      {tab === 'sotuv' && (
        <form className="pg-f" onSubmit={submitSklad}>
          <div className="ks-h"><h2>Kilolab sotish</h2>{who}</div>
          <div className="ld-p">
            <label className="c">Mijoz<CustomerSelect value={sklad.customer} onChange={v => setSklad({ ...sklad, customer: v })} placeholder="Ismini yozing" width="100%" required /></label>
            <label className="c">Sement turi
              <select value={sklad.cementType} onChange={e => setSklad({ ...sklad, cementType: e.target.value })} required>
                <option value="">Tanlang</option>
                {cementTypes.map(t => <option key={t} value={t}>{t} ({fmt(skladKgByType[t] || 0)} kg bor)</option>)}
              </select>
            </label>
            <label>Necha kilo<input type="number" step="0.01" value={sklad.kg} onChange={e => setSklad({ ...sklad, kg: e.target.value })} required /></label>
            <label>1 kilosi<MoneyInput value={sklad.pricePerKg} onChange={e => setSklad({ ...sklad, pricePerKg: e.target.value })} placeholder="masalan 800" required /></label>
            <label className="c">Izoh<input value={sklad.note} onChange={e => setSklad({ ...sklad, note: e.target.value })} placeholder="yozmasa ham bo'ladi" /></label>
          </div>
          {/* Turi belgilanmagan qoldiq — turlar yig'indisi jamiga to'g'ri kelmasa, farq shu yerda ko'rinadi */}
          {Math.abs(skladKgUntyped) > 0.001 && <p className="pg-t">Omborda yana {fmt(skladKgUntyped)} kg sement bor, lekin turi yozilmagan.</p>}
          <CustStateBar state={custState(sklad.customer)} name={sklad.customer} />
          <ChanBtns value={sklad.channel} onChange={v => setSklad({ ...sklad, channel: v })}
            extra={[{ v: 'nasiya', label: 'Qarzga' }, { v: 'avans', label: 'Avansidan' }]} />
          <div className="pg-go">
            <button type="submit" className="btn">Sotdim</button>
            {skSum > 0 && <b>{fmt(skSum)} so'm</b>}
            <span>
              {sklad.customer && sklad.channel === 'avans' && skSum > skladCustAdv
                ? `Avansi ${fmt(skladCustAdv)} so'm, yetmagani qarzga yoziladi`
                : sklad.channel === 'nasiya' ? 'Qarzlar ro\'yxatiga tushadi' : 'Chek chiqadi'}
            </span>
          </div>
        </form>
      )}

      {tab === 'xarajat' && isAdmin && <ExpenseReport cashRows={cashRows} bankRows={bankRows} clickRows={clickRows} />}

      {/* ── KILOLAB SOTUVLAR ── */}
      {tab === 'sotuv' && (
        <>
          <p className="rb-say">Kilolab jami <b>{fmt(totalSkladKgSold)} kg</b> sotilgan, <b>{fmt(totalSkladSomSold)} so'm</b>.</p>
          <div className="pg-bar">
            <input type="search" placeholder="Mijoz yoki izoh" value={skladSearch} onChange={e => setSkladSearch(e.target.value)} />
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
                { header: "To'lov",     value: r => CH_NAME[r.channel] || r.channel || '' },
                { header: 'Izoh',       value: r => r.note || '' },
                { header: 'Xodim',      value: r => r.worker || '' },
              ]}
              rows={filteredSklad}
            />
          </div>
          <DateRangeFilter value={skladRange} onChange={setSkladRange} />
          {filteredSklad.length === 0 ? <p className="sh-ok">Kilolab sotuv topilmadi.</p> : (
            <>
              <table className="tb">
                <thead><tr><th>Mijoz</th><th>Sana</th><th>Sement</th><th className="n">Kilo</th><th className="n">1 kilosi</th><th className="n">Jami</th><th>To'lov</th><th>Kim yozgan</th><th /></tr></thead>
                <tbody>
                  {pagedSklad.map(r => (
                    <tr key={r.id} ref={isFocused(r.id) ? focusRef : null} className={isFocused(r.id) ? 'fc' : ''}>
                      <td className="h"><button className="rb-n" onClick={() => setCard(r.customer)}>{r.customer}</button>{r.note && <small>{r.note}</small>}</td>
                      <td data-l="Sana">{r.date}</td>
                      <td data-l="Sement">{r.cementType || '—'}</td>
                      <td className="n" data-l="Kilo">{fmt(Math.abs(Number(r.kg || 0)))}</td>
                      <td className="n" data-l="1 kilosi">{fmt(r.pricePerKg)}</td>
                      <td className="n big" data-l="Jami">{fmt(Math.abs(Number(r.kg || 0)) * Number(r.pricePerKg || 0))}</td>
                      <td className={r.channel === 'nasiya' ? 'bad' : ''} data-l="To'lov">{CH_NAME[r.channel] || r.channel || '—'}</td>
                      <td data-l="Kim yozgan">{r.worker || '—'}</td>
                      <td className="a"><div className="rb-b">
                        <button onClick={() => printSkladChek(r)}>Chek</button>
                        <button onClick={() => setEditSkladRow(r)}>Tuzatish</button>
                        <button className="q" onClick={() => { if (window.confirm("Shu sotuv o'chirilsinmi? Uning puli yoki qarzi ham o'chadi.")) deleteSkladSotuv(r.id); }}>O'chirish</button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Paginator total={filteredSklad.length} page={skladPage} setPage={setSkladPage} pageSize={SK_PAGE} />
            </>
          )}
        </>
      )}

      {/* ── BUGUNGI JURNAL ── */}
      {(tab === 'kirim' || tab === 'chiqim') && (
        <>
          <p className="rb-say">{journalRows.length === 0 ? "Bugun hali pul yozilmagan." : <>Bugun <b>{fmt(todayIn)} so'm</b> keldi, <b>{fmt(-todayOut)} so'm</b> ketdi.</>}</p>
          {journalRows.length > 0 && (
            <>
              <table className="tb">
                <thead><tr><th>Nima</th><th>Vaqti</th><th>Qayerda</th><th className="n">Summa</th><th>Kim yozgan</th><th /></tr></thead>
                <tbody>
                  {journalRows.map((r, i) => {
                    const amt = Number(r.amount || 0);
                    const nas = r._ch === 'nasiya_sklad';
                    const text = String(r.desc || r.note || '').replace(/^↔️ \S+ /, '').replace(/^\W*Qarz to'lovi: /, '');
                    const sale = r.sourceType === 'sale' && (salesRows || []).find(s => s.id === r.sourceId);
                    return (
                      <tr key={`${r._ch}-${r.id || i}`}>
                        <td className="h">
                          {r.customer ? <button className="rb-n" onClick={() => setCard(r.customer)}>{r.customer}</button> : <b>{opName(r)}</b>}
                          <small>{[r.customer && opName(r), text !== r.customer && text].filter(Boolean).join(', ')}</small>
                        </td>
                        <td data-l="Vaqti">{timeStr(r.createdAt)}</td>
                        <td data-l="Qayerda">{CH_NAME[r._ch]}</td>
                        <td className={`n big ${!nas && amt > 0 ? 'in' : ''}`} data-l="Summa">{nas ? <span className="bad">{fmt(r._nasiyaAmt)} qarzga</span> : `${amt > 0 ? '+' : ''}${fmt(amt)}`}</td>
                        <td data-l="Kim yozgan">{r.worker || '—'}</td>
                        <td className={`a ${nas ? 'e' : ''}`}>{!nas && <div className="rb-b">
                          {sale && <button onClick={() => printSaleReceipt(sale, receiptOpts(sale.customer))}>Chek</button>}
                          <button onClick={() => setEditRow({ row: r, channel: r._ch })}>Tuzatish</button>
                          {/* O'tkazma JUFTLIGI bilan o'chadi (aks holda pul yo'qdan paydo
                              bo'ladi). Avtomatik yozuvlar o'z bo'limidan o'chadi. */}
                          {r.transferId ? <button className="q" onClick={() => handleDelTransfer(r)}>Bekor qilish</button>
                            : isTaken(r) ? <button className="q" onClick={() => handleCancelTaken(r)}>Bekor qilish</button>
                            : !r.auto && <button className="q" onClick={() => handleDelRow(r)}>O'chirish</button>}
                        </div>}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><td>Bugun qolgani, hammasi birga</td><td colSpan={2} /><td className="n" data-l="Jami">{todayIn + todayOut > 0 ? '+' : ''}{fmt(todayIn + todayOut)}</td><td colSpan={2} /></tr></tfoot>
              </table>
              <div className="pg-bar ks-e">
                <ExcelExport
                  filename={`Jurnal_${today.replace(/\./g, '-')}`}
                  sheetName="Jurnal"
                  title={`Bugungi jurnal — ${today}`}
                  columns={[
                    { header: 'Vaqt',       value: r => timeStr(r.createdAt) },
                    { header: 'Kanal',      value: r => CH_NAME[r._ch] || '' },
                    { header: 'Operatsiya', value: opName },
                    { header: 'Mijoz',      value: r => r.customer || '' },
                    { header: 'Izoh',       value: r => r.desc || r.note || '' },
                    { header: 'Summa',      value: r => r._ch === 'nasiya_sklad' ? r._nasiyaAmt : Number(r.amount || 0) },
                    { header: 'Xodim',      value: r => r.worker || '' },
                  ]}
                  rows={journalRows}
                />
              </div>
            </>
          )}
        </>
      )}

      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
      {editRow && <EditModal row={editRow.row} channel={editRow.channel} onSave={saveEdit} onClose={() => setEditRow(null)} />}
      {notifyConfirm && (
        <Modal title="Mijozga xabar yuborilsinmi?" onClose={() => setNotifyConfirm(null)}>
          <p>{notifyConfirm.customer} to'lovi {fmt(notifyConfirm.amount)} so'mga tuzatilganini Telegramda biladi.</p>
          <div className="pg-go">
            <button className="btn" onClick={() => {
              api.notifyCustomerPayment(notifyConfirm.customer, notifyConfirm.amount, notifyConfirm.channel, null, true).catch(() => {});
              setNotifyConfirm(null);
              showToast('Xabar yuborildi');
            }}>Yuborish</button>
            <button className="btn q" onClick={() => setNotifyConfirm(null)}>Kerak emas</button>
          </div>
        </Modal>
      )}
      {editSkladRow && (
        <SkladEditModal
          row={editSkladRow}
          onSave={(fields) => { if (!updateSkladRow(editSkladRow.id, fields)) return; setEditSkladRow(null); showToast('Saqlandi'); }}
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

  return (
    <Modal title="Yozuvni tuzatish" onClose={onClose}>
      <p>{row.date}, {CH_NAME[channel]}, {Number(row.amount) < 0 ? 'pul berilgan' : 'pul olingan'}: {fmt(Math.abs(Number(row.amount || 0)))} so'm.
        {isAuto && (isTransfer ? " Pul ko'chirishda faqat izohni tuzatsa bo'ladi. Summa xato bo'lsa, bekor qilib qayta yozing."
          : " Bu yozuv o'zi tushgan, shu yerda faqat izohni tuzatsa bo'ladi.")}</p>
      <form onSubmit={handleSave}>
        <div className="ld-p">
          {!isAuto && <label>Qancha<MoneyInput value={amount} onChange={e => setAmount(e.target.value)} required /></label>}
          <label className="c">Izoh<input value={desc} onChange={e => setDesc(e.target.value)} required /></label>
        </div>
        <div className="pg-go"><button type="submit" className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}

// ── SkladEditModal ─────────────────────────────────────────────────────────────
function SkladEditModal({ row, onSave, onClose }) {
  const kgAbs = Math.abs(Number(row.kg || 0));
  const [customer, setCustomer] = useState(row.customer || '');
  const [note,     setNote]     = useState(row.note || '');
  return (
    <Modal title="Kilolab sotuvni tuzatish" onClose={onClose}>
      <p>{row.date}, {fmt(kgAbs)} kg, {fmt(kgAbs * Number(row.pricePerKg || 0))} so'm, {CH_NAME[row.channel] || row.channel}. Kilosi yoki narxi xato bo'lsa, o'chirib qayta yozing.</p>
      <form onSubmit={e => { e.preventDefault(); onSave({ customer, note }); }}>
        <div className="ld-p">
          <label className="c">Mijoz<input value={customer} onChange={e => setCustomer(e.target.value)} required /></label>
          <label className="c">Izoh<input value={note} onChange={e => setNote(e.target.value)} /></label>
        </div>
        <div className="pg-go"><button type="submit" className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}
