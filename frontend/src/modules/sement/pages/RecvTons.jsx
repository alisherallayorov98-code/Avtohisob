import { useState, useRef, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../context/DataContext';
import ExcelExport from '../components/ExcelExport';
import Paginator from '../components/Paginator';
import { sameName, uniqueNames, custRows } from '../lib/customerRef';
import { excelDateToStr } from '../lib/excelDate';
import { parseNum } from '../lib/parseNum';
import MoneyInput from '../components/MoneyInput';
import SupplierSelect from '../components/SupplierSelect';
import CustomerSelect from '../components/CustomerSelect';
import DateRangeFilter from '../components/DateRangeFilter';
import { filterByRange, sortByDateDesc } from '../lib/dateRange';
import { useFocusRow } from '../lib/useFocusRow';
import { ticketFromCard, ticketKey } from '../lib/birjaRecon';
import { matchImport, openLoads } from '../lib/loadControl';
import Modal from '../components/Modal';
import PriceFix from '../components/PriceFix';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(3); };
const todayFull = () => {
  const d = new Date();
  return [String(d.getDate()).padStart(2,'0'), String(d.getMonth()+1).padStart(2,'0'), d.getFullYear()].join('.');
};

// Zavoddan yuk 99% holatda bank o'tkazmasi bilan olinadi — bank birinchi
const TOLOV    = [['bank', 'Bank'], ['naqd', 'Naqd'], ['click', 'Click']];
const SALE_PAY = [['naqd', 'Naqd'], ['bank', 'Bank'], ['click', 'Click'], ['nasiya', 'Qarzga'], ['avans', 'Avansidan']];
const chName   = (v) => (SALE_PAY.find(([k]) => k === v) || [])[1] || v || '—';

// ── Shablon Excel yaratish ────────────────────────────────────────────────────
const downloadTemplate = () => {
  // Ustunlar: A=имя, B=марка, C=номер, D=объем, E=цена, F=сумма, G=время, H=карта
  // (Avvalgi versiyadagi ortiqcha bo'sh ustun olib tashlandi.)
  const headers = [
    'имя клиента', 'Марка цемента', 'Номер автомобиля',
    'объем', 'Цена за еден', 'Сумма',
    'Время выезда из завода', 'Название бумажной карты',
    'Шартнома / Тикет №'
  ];
  const example = [
    'ZAVOD NOMI MCHJ', '42.5B-K мешание', '30953LBA',
    50, 670000, 33500000,
    '2026-06-08 22:35:42', 'Samarkand Dealer mashina',
    'A26007338'
  ];
  const ws  = XLSX.utils.aoa_to_sheet([headers, example]);
  const wb  = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sement');
  XLSX.writeFile(wb, 'sement_shablon.xlsx');
};

export default function RecvTons() {
  const data = useData();
  const {
    recvRows, addRecvRow, updateRecvRow, deleteRecvRow, importRecvRows, verifyRecvRow,
    addSaleRow, updateSaleRow, addSupplier,
    currentWorker, setCurrentWorker,
    warehouses, defaultWhId, currentUser, appSettings,
    skladRows, addSkladKirim,
    salesRows, skladSourceIds,
    cementTypes, cementTypeOfBrand, learnBrandType,
    advanceBalanceOf, debtRows, custRef, workers,
  } = data;
  // Sotuvchi mijozning avansi/qarzini yoddan bilmaydi — taqsimlash oynasida
  // mijoz tanlangan zahoti shu ikki raqam ko'rsatiladi (pastda "CustBalance").
  // Ommaviy o'chirish faqat Sozlamalarda ruxsat berilgan bo'lsa ishlaydi.
  // Admin bu ruxsatni yopganda tugma ham, belgilash ustuni ham yo'qoladi.
  const bulkOn = !!appSettings?.allowBulkDelete;
  // Ruxsat yopilsa, ilgari belgilangan qatorlar "osilib" qolmasin —
  // aks holda ruxsat qayta ochilganda eski tanlov bilan o'chirilib ketardi.
  useEffect(() => { if (!bulkOn) setSelected(new Set()); }, [bulkOn]);

  // Ombor nomi (taqsimlanmagan tonna qayerda qolishini aytish uchun)
  const whNameOf = (id) => (warehouses.find(w => w.id === id) || {}).name || 'Asosiy ombor';
  // Qatorning tiket (shartnoma) raqami. Eski yozuvlarda contractNo bo'sh, lekin
  // tiket "Karta nomi" ichida turadi — shuning uchun ko'rsatish, filtrlash va
  // eksportda hamma joyda shu yordamchi ishlatiladi (bazaga tegmaydi).
  const contractOf = (r) => String(r?.contractNo || '').trim() || ticketFromCard(r?.cardName);
  const debtBalanceOf = (name) => custRows(debtRows, custRef(name))
    .reduce((s, r) => s + Math.max(0, Number(r.amount || 0) - Number(r.paid || 0)), 0);
  const [editRecv, setEditRecv] = useState(null); // tahrirlash uchun
  const myWh = currentUser?.warehouseId || defaultWhId;
  const [verifyRow, setVerifyRow] = useState(null); // tasdiqlash modali
  // Taqsimlash: har bir qator { id, type:'sklad'|'mijoz', customer, tons, pricePerTon, paymentChannel }
  const [splits, setSplits] = useState([]);
  const [range, setRange] = useState({ from: '', to: '' }); // sana oralig'i filtri
  const [selected, setSelected] = useState(new Set()); // ommaviy tanlash
  const [menuId, setMenuId] = useState(null);   // "Yana" menyusi ochiq qator
  const [only, setOnly] = useState('');         // '' | 'pending' | 'open'
  const [addOpen, setAddOpen] = useState(false); // qo'lda yozish formasi

  const [form, setForm] = useState({
    source:'', brand:'', vehicleNo:'', tons:'', pricePerTon:'',
    paymentChannel:'bank', cardName:'', factoryTime:'', izoh:'', warehouseId:'',
    cementType:'', contractNo:'',
  });
  const [filterSource, setFilterSource] = useState('');
  const [filterBrand,  setFilterBrand]  = useState('');
  const [filterContract, setFilterContract] = useState(''); // shartnoma (tiket) №
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 100;
  const PREVIEW_MAX = 200;   // Excel preview'da ko'rsatiladigan eng ko'p qator
  const [takeFix, setTakeFix] = useState(new Set());  // zavod faylidan olinadigan tuzatishlar
  const [priceFix, setPriceFix] = useState(null);     // null | 'yangi' | [{ row, price }]
  const [importRows,   setImportRows]   = useState(null); // Excel preview
  const [bulkContract, setBulkContract] = useState('');   // preview: barchasiga tiket №
  const [modalSource,  setModalSource]  = useState(null); // Akt Sverka

  const fileRef  = useRef();
  const printRef = useRef();

  // ── Qo'lda qo'shish ──────────────────────────────────────────────────────
  const handleAdd = (e) => {
    e.preventDefault();
    if (!form.source) { alert('Zavod / Manba nomini kiriting!'); return; }
    if (!form.tons)   { alert('Tonna kiritilmagan!'); return; }
    addSupplier({ name: form.source }); // yangi manbaani bazaga saqlab qo'yamiz
    const created = addRecvRow({
      source: form.source, brand: form.brand,
      vehicleNo: form.vehicleNo, tons: form.tons,
      pricePerTon: form.pricePerTon || 0,
      paymentChannel: form.paymentChannel,
      cardName: form.cardName, factoryTime: form.factoryTime,
      izoh: form.izoh,
      warehouseId: form.warehouseId || myWh,
      cementType: form.cementType || '',
      // Shartnoma / tiket raqami — birja bilan solishtirish uchun kalit
      contractNo: form.contractNo || '',
    });
    if (!created) return; // rad etilsa forma tozalanmaydi
    learnBrandType(form.brand, form.cementType); // marka ↔ tur biriktirilishi eslab qolinadi
    setForm({ source:'', brand:'', vehicleNo:'', tons:'', pricePerTon:'',
              paymentChannel:'bank', cardName:'', factoryTime:'', izoh:'', warehouseId:'',
              cementType:'', contractNo: form.contractNo });
  };

  // ── Excel import ──────────────────────────────────────────────────────────
  // Sonlarni o'qish uchun umumiy parser ishlatiladi (lib/parseNum.js): bu
  // yerda o'z nusxasi bor edi va ikkalasi vaqt o'tib bir-biridan uzoqlashishi
  // mumkin edi. Farq: parseNum yaroqsiz qiymatga 0 qaytaradi — quyidagi
  // `> 0` tekshiruvlari uchun bu NaN bilan bir xil natija beradi.

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => alert("Faylni o'qib bo'lmadi.");
    reader.onload = (ev) => {
      let data;
      try {
        // cellDates: false — sana/vaqt xom seriya raqami bo'lib keladi.
        // cellDates:true bilan Date obyekti kelardi va u String(...) qilinganda
        // "Mon Jul 06 2026 …" ko'rinishiga aylanib, keyingi sana ajratish
        // butunlay ishlamasdi: har bir yuk BUGUNGI sana bilan yozilardi.
        const wb   = XLSX.read(ev.target.result, { type: 'binary', cellDates: false });
        const ws   = wb.Sheets[wb.SheetNames[0]];
        if (!ws) { alert("Faylda varaq topilmadi."); return; }
        data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      } catch (err) {
        // Ilgari xato ushlanmasdi — buzuq fayl yuklansa hech qanday javob
        // bo'lmay, foydalanuvchi nima bo'lganini bilmay qolardi.
        alert(`Excel faylni o'qishda xato:\n${err?.message || err}`);
        return;
      }

      // 1-qator sarlavha, 2-qatordan boshlab ma'lumot.
      // A=imya(0) B=marka(1) C=avto(2) D=hajm(3) E=narx(4) F=summa(5) G=vaqt(6)
      // H=karta(7) I=shartnoma/tiket(8)
      const rows = [];
      const skipped = [];
      for (let i = 1; i < data.length; i++) {
        const row = data[i];
        if (!row || row.every(c => String(c ?? '').trim() === '')) continue; // butunlay bo'sh qator
        const tons  = parseNum(row[3]);       // D ustun (hajm)
        const price = parseNum(row[4]);       // E ustun (narx)
        if (!(tons > 0)) {
          skipped.push(`${i + 1}-qator: hajm "${row[3]}" o'qilmadi`);
          continue;
        }
        const p = price > 0 ? price : 0;
        const summa = parseNum(row[5]);
        rows.push({
          source:     String(row[0] || '').trim(),
          brand:      String(row[1] || '').trim(),
          vehicleNo:  String(row[2] || '').trim(),
          tons,
          pricePerTon: p,
          summa:      isFinite(summa) && summa > 0 ? summa : tons * p,
          factoryTime: typeof row[6] === 'number' ? excelDateToStr(row[6]) : row[6] ? String(row[6]).trim() : '',
          // Yuk sanasi shu yerda aniqlanadi: G ustun Excel seriya raqami
          // bo'lsa ham, matn bo'lsa ham "kk.oo.yyyy" ga keltiriladi.
          date: excelDateToStr(row[6]) || '',
          cardName:   String(row[7] || '').trim(),
          // Zavoddan yuk 99% holatda BANK o'tkazmasi bilan olinadi. Ilgari
          // import qilingan har bir qatorga "naqd" yozilardi — kassa hisoboti
          // ham, yetkazib beruvchi bilan hisob-kitob ham noto'g'ri chiqardi.
          paymentChannel: 'bank',
          // Shartnoma (tiket) raqami — birja bilan solishtirish kaliti.
          // I ustunda bo'lmasa, "Karta nomi" (H) ichidan avtomatik ajratiladi:
          // zavod fayllarida tiket aynan o'sha yerda "A26010163 (7)" ko'rinishida
          // keladi. Ikkalasi ham bo'lmasa, preview oynasida qo'lda qo'yiladi.
          contractNo: String(row[8] || '').trim() || ticketFromCard(row[7]),
          // Sement turi zavod markasidan avtomat aniqlanadi (Sozlamalardagi
          // "Marka → tur" jadvali bo'yicha). Ilgari import qilingan yuklarning
          // turi umuman bo'sh qolardi va sotuvchi har birini qo'lda tanlardi.
          cementType: cementTypeOfBrand(String(row[1] || '').trim()).type,
          izoh: '',
        });
      }
      // Tashlab ketilgan qatorlar haqida XABAR BERAMIZ (ilgari sukut saqlanardi)
      if (skipped.length) {
        alert(
          `${rows.length} qator o'qildi, ${skipped.length} qator tashlab ketildi:\n\n` +
          skipped.slice(0, 10).join('\n') +
          (skipped.length > 10 ? `\n...yana ${skipped.length - 10} ta` : '')
        );
      }
      if (!rows.length && !skipped.length) alert("Faylda ma'lumot topilmadi.");
      setTakeFix(new Set());
      setImportRows(rows);
      e.target.value = '';
    };
    reader.readAsBinaryString(file);
  };

  // Excel import tasdiqlash (tarixiy ma'lumot — kassaga ta'sir qilmaydi, unikal id)
  const confirmImport = () => {
    if (!importRows) return;
    // Bor yuk qayta qo'shilmaydi (fayl ikki marta yuklansa zavod qarzi ikkilanardi).
    const m = matchImport(importRows, recvRows);
    const take = m.farq.filter(x => takeFix.has(x.row.id));
    if (m.yangi.length) importRecvRows(m.yangi);
    take.filter(x => x.tons).forEach(x => updateRecvRow(x.row.id, { tons: x.file.tons }));
    // Narx tuzatishi alohida oynada: u yerda shu yukdan qilingan sotuvlar ham to'g'rilanadi
    const byPrice = take.filter(x => x.price).map(x => ({ row: x.row, price: x.file.pricePerTon }));
    if (byPrice.length) setPriceFix(byPrice);
    setTakeFix(new Set());
    setImportRows(null);
  };

  // ── Tasdiqlash (+ ixtiyoriy birdan sotish) ───────────────────────────────
  const openVerify = (r) => {
    // Tiket raqami yozilmagan bo'lsa — "Karta nomi" dan avtomatik olib qo'yamiz.
    // Xodim uni qo'lda ko'chirib yozishi shart emas; kerak bo'lsa tahrirlaydi.
    // Sement turi ham shu yerda markadan to'ldiriladi — sotuvchi "— tanlang —"
    // ni ko'rmaydi, tayyor turni faqat tasdiqlaydi (kerak bo'lsa o'zgartiradi).
    setVerifyRow({ ...r, contractNo: contractOf(r), cementType: r.cementType || cementTypeOfBrand(r.brand).type });
    setSplits([]);
  };
  const closeVerify = () => { setVerifyRow(null); setSplits([]); };

  const addSplit = (type) => setSplits(p => [...p, { id: Date.now() + Math.random(), type, customer: '', tons: '', pricePerTon: '', paymentChannel: 'naqd' }]);
  // Mijoz tanlanganda to'lov turi AVTOMATIK "Avansdan" ga o'tadi (agar mijozning
  // ishlatilmagan avansi bo'lsa va xodim to'lov turini o'zi hali tanlamagan
  // bo'lsa). Sabab: sotuvchi 400+ mijozning avansini yoddan bilmaydi —
  // avansi bor mijozga jimgina naqd/nasiya yozilib ketardi. Xodim to'lov
  // turini o'zi o'zgartirsa (chTouched), boshqa aralashmaymiz.
  const updateSplit = (id, field, val) => setSplits(p => p.map(s => {
    if (s.id !== id) return s;
    const next = { ...s, [field]: val };
    if (field === 'paymentChannel') next.chTouched = true;
    if (field === 'customer' && !s.chTouched) {
      next.paymentChannel = advanceBalanceOf(val) > 0 ? 'avans' : s.paymentChannel;
      next.autoAvans = advanceBalanceOf(val) > 0;
    }
    return next;
  }));
  const removeSplit = (id) => setSplits(p => p.filter(s => s.id !== id));

  const confirmVerify = () => {
    if (!verifyRow.source) { alert('Zavod nomini kiriting'); return; }
    const tons = parseNum(verifyRow.tons);
    if (!(tons > 0)) { alert("Tonna 0 dan katta bo'lishi kerak."); return; }
    // Sement turi SHART. Bo'sh o'tsa yuk "turi noma'lum" bo'lib skladga kiradi
    // va tur bo'yicha qoldiq (Kassir sahifasi) yolg'on ko'rsatadi.
    if (!verifyRow.cementType) {
      alert("Sement turini tanlang.\n\nMarka bo'yicha avtomat aniqlanmadi — tanlaganingiz shu marka uchun eslab qolinadi va boshqa so'ralmaydi.");
      return;
    }
    // Marka ↔ tur biriktirilishini eslab qolamiz (taxmin tasdiqlangani ham
    // shu yerda qat'iylashadi) — bir xil yuk keyingi safar ham bir xil turga
    // tushadi, ikki xil nomlanish yo'qoladi.
    learnBrandType(verifyRow.brand, verifyRow.cementType);
    // ── Taqsimlash validatsiyasi ────────────────────────────────────────────
    // Har bir qator MUSBAT bo'lishi shart. Ilgari `!Number(sp.tons)` faqat
    // nol/bo'shni ushlardi: manfiy tonna o'tib ketib, quyida addSaleRow /
    // addSkladKirim uni jimgina rad etardi — yuk esa allaqachon tasdiqlangan
    // bo'lardi va xodim taqsimlash bo'ldi deb o'ylardi.
    for (const sp of splits) {
      const t = parseNum(sp.tons);
      if (!(t > 0)) { alert("Har bir taqsimlash qatorida tonna 0 dan katta bo'lishi kerak."); return; }
      if (sp.type === 'mijoz') {
        if (!sp.customer) { alert('Mijoz uchun ism kiriting'); return; }
        if (!(parseNum(sp.pricePerTon) > 0)) { alert("Mijoz uchun narx 0 dan katta bo'lishi kerak."); return; }
      }
    }
    const splitTotal = splits.reduce((s, sp) => s + parseNum(sp.tons), 0);
    if (splitTotal > tons + 0.001) { alert(`Taqsimlangan tonna (${fmtT(splitTotal)}) umumiy tonnadan (${fmtT(tons)}) oshib ketdi!`); return; }
    addSupplier({ name: verifyRow.source });
    // 1) Tasdiqlash → yetkazib beruvchiga qarz.
    // Natija TEKSHIRILADI: tasdiqlash rad etilsa (masalan tonna 0), quyidagi
    // taqsimlash baribir bajarilib, tasdiqlanmagan yukdan sotuv yaratilardi.
    if (!verifyRecvRow(verifyRow.id, {
      source: verifyRow.source, brand: verifyRow.brand,
      tons, pricePerTon: parseNum(verifyRow.pricePerTon),
      paymentChannel: verifyRow.paymentChannel,
      warehouseId: verifyRow.warehouseId || myWh,
      cementType: verifyRow.cementType || '',
      contractNo: verifyRow.contractNo || '',
      // Belgilanmasa va mijozga yozilmasa — yuk "Egasiz yuklar"da ko'rinib turadi
      ...(verifyRow.toStock ? { toStock: { at: Date.now(), by: currentUser?.name || '', tons: Math.max(0, tons - splitTotal) } } : {}),
    })) return;
    // 2) Taqsimlash — har bir qator.
    // Natijalar sanaladi: bir qator rad etilsa (masalan sklad sig'imi yetmasa)
    // xodim buni bilishi kerak — yuk allaqachon tasdiqlangan bo'ladi va
    // taqsimlanmagan qism ulgurji qoldiqda qolib ketadi.
    const vehicleNo = verifyRow.vehicleNo || '';
    const desc = `${verifyRow.source}${verifyRow.brand ? ' · ' + verifyRow.brand : ''}`;
    const failed = [];
    for (const sp of splits) {
      const spTons = parseNum(sp.tons);
      if (sp.type === 'mijoz') {
        const ok = addSaleRow({
          customer: sp.customer,
          tons: spTons,
          pricePerTon: parseNum(sp.pricePerTon),
          paymentChannel: sp.paymentChannel,
          warehouseId: verifyRow.warehouseId || myWh,
          vehicleNo,
          date: verifyRow.factoryTime || verifyRow.date,
          factoryTime: verifyRow.factoryTime || '',
          note: `Zavod: ${verifyRow.source}`,
          recvId: verifyRow.id,
          cementType: verifyRow.cementType || '',
          // Tiket (shartnoma) raqami sotuvga ko'chadi — qarz qatorida "bu qarz
          // qaysi tiketdagi yukdan chiqqan" ko'rinishi uchun.
          contractNo: verifyRow.contractNo || '',
        });
        if (!ok) failed.push(`${sp.customer} — ${fmtT(spTons)} tn (sotuv)`);
      } else {
        const ok = addSkladKirim(verifyRow.id, spTons * 1000, desc, verifyRow.cementType || '');
        if (!ok) failed.push(`${fmtT(spTons)} tn (skladga)`);
      }
    }
    if (failed.length) {
      alert(
        `Yuk tasdiqlandi, lekin quyidagi taqsimlash bajarilmadi:\n\n` +
        failed.map(f => `· ${f}`).join('\n') +
        `\n\nBu miqdor ulgurji qoldiqda qoldi — kerak bo'lsa qo'lda taqsimlang.`
      );
    }
    closeVerify();
  };

  // ── Filtrlar ──────────────────────────────────────────────────────────────
  // Manba nomlari normallashtirilib yagonalashtiriladi: "Kizilkum sement" va
  // "Kizilkum Sement" filtr ro'yxatida ikki qator bo'lib chiqmasin.
  const sourceList = uniqueNames(recvRows.map(r => r.source));
  const brandList  = [...new Set(recvRows.map(r => r.brand).filter(Boolean))];
  // Shartnoma (tiket) raqamlari — filtr ro'yxati uchun
  const contractList = [...new Set(recvRows.map(contractOf).filter(Boolean))].sort();

  const pendingCount = recvRows.filter(r => r.pending).length;
  // Mijozga yozilmagan yuklar — "Egasiz yuklar" sahifasi bilan bir xil qoida
  const openMap = useMemo(() => new Map(openLoads(data).map(x => [x.row.id, x.left])), [recvRows, salesRows, skladRows, data.soldRows, data.cementOpening]); // eslint-disable-line react-hooks/exhaustive-deps
  const buyersOf = useMemo(() => {
    const m = new Map();
    salesRows.forEach(x => { if (x.recvId == null) return; const l = m.get(x.recvId) || []; if (!l.includes(x.customer)) l.push(x.customer); m.set(x.recvId, l); });
    return m;
  }, [salesRows]);

  let filtered = recvRows;
  if (filterSource) filtered = filtered.filter(r => sameName(r.source, filterSource));
  if (filterBrand)  filtered = filtered.filter(r => r.brand  === filterBrand);
  // Tiket bo'yicha izlash: to'liq raqamni yozish shart emas — bo'lagi ham
  // yetadi ("10163"). Katta-kichik harf va "-", bo'sh joy farqi hisobga olinmaydi.
  if (filterContract) {
    const q = ticketKey(filterContract);
    filtered = filtered.filter(r => ticketKey(contractOf(r)).includes(q) || ticketKey(r.vehicleNo).includes(q));
  }
  if (only === 'pending') filtered = filtered.filter(r => r.pending);
  if (only === 'open')    filtered = filtered.filter(r => openMap.has(r.id));
  filtered = filterByRange(filtered, range); // sanadan–sanagacha

  const totalTons = filtered.reduce((s,r) => s + Number(r.tons||0), 0);
  const totalSum  = filtered.reduce((s,r) => s + Number(r.tons||0)*Number(r.pricePerTon||0), 0);
  useEffect(() => { setPage(1); setSelected(new Set()); }, [filterSource, filterBrand, filterContract, only, range.from, range.to]);
  // Ro'yxat SANA bo'yicha (yangi → eski) tartiblanadi, kiritilish tartibida
  // emas: eski sanali fayl keyin yuklansa ham o'z joyiga tushadi.
  const sortedFiltered = sortByDateDesc(filtered);
  const paged = sortedFiltered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  // Mijoz kartochkasidagi "manba" oynasidan kelingan bo'lsa (?focus=id) —
  // kerakli sahifaga o'tiladi va qator sariq bilan ajratiladi.
  const { rowRef: focusRef, isFocused } = useFocusRow(sortedFiltered, PAGE_SIZE, setPage);

  const toggleSelect = (id) => setSelected(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s; });
  const allPageSelected = paged.length > 0 && paged.every(r => selected.has(r.id));
  const toggleAllPage = () => {
    if (allPageSelected) {
      setSelected(prev => { const s = new Set(prev); paged.forEach(r => s.delete(r.id)); return s; });
    } else {
      setSelected(prev => { const s = new Set(prev); paged.forEach(r => s.add(r.id)); return s; });
    }
  };
  // O'chirish ikki qadamli: yolg'iz ✕ tugmasi juda "oson" edi — qo'l tegib
  // ketsa zavoddan olingan yuk o'chib, sement qoldig'i buzilardi. Endi "⋮"
  // bosiladi, menyudan "O'chirish" tanlanadi va shundan keyin tasdiq so'raladi.
  const handleRowDelete = (r) => {
    setMenuId(null);
    if (window.confirm(
      `Haqiqatan o'chirasizmi?\n\n` +
      `${r.date} · ${r.source || '—'} · ${fmtT(r.tons)} tn` +
      (r.vehicleNo ? ` · ${r.vehicleNo}` : '') +
      `\n\nBu yozuv o'chsa, sement qoldig'i shuncha kamayadi.`
    )) deleteRecvRow(r.id);
  };

  const handleBulkDelete = () => {
    // Ikkinchi to'siq: ruxsat yopiq bo'lsa, tugma ko'rinmasa ham funksiya
    // ishlamasin (eski tanlov yoki tasodifiy chaqiruvdan himoya).
    if (!appSettings?.allowBulkDelete) { alert("Ommaviy o'chirishga ruxsat yo'q (Sozlamalardan yoqiladi)."); return; }
    if (selected.size === 0) return;
    // Sotuvi bor yuklarni oldindan ajratamiz — aks holda har biri uchun
    // alohida ogohlantirish oynasi chiqib ketardi.
    const ids = [...selected];
    const blocked = ids.filter(id => salesRows.some(s => s.recvId === id));
    const free    = ids.filter(id => !blocked.includes(id));
    if (blocked.length && !window.confirm(
      `${blocked.length} ta yozuvdan sotuv qilingan — ular o'chirilmaydi.\n\n` +
      `Qolgan ${free.length} ta yozuv o'chirilsinmi?`
    )) return;
    if (!blocked.length && !window.confirm(`${selected.size} ta yozuv o'chirilsinmi? Bu amalni qaytarib bo'lmaydi.`)) return;
    // Natija SANALADI: deleteRecvRow sotuvdan tashqari sklad bo'yicha ham rad
    // etishi mumkin (o'sha yukdan skladga o'tkazilgan qism sotilgan bo'lsa).
    // Ilgari natija e'tiborsiz qolardi — xodim hammasi o'chdi deb o'ylardi.
    let done = 0;
    const kept = [];
    free.forEach(id => {
      if (deleteRecvRow(id)) { done++; }
      else { kept.push(id); }
    });
    setSelected(new Set(kept));   // o'chmaganlar tanlangan holda qoladi
    if (kept.length) {
      alert(`${done} ta yozuv o'chirildi.\n${kept.length} tasi o'chirilmadi (yuqoridagi sabablarga ko'ra) — ular tanlangan holda qoldi.`);
    }
  };

  // ── Zavod bilan akt: chop etish ───────────────────────────────────────────
  const handlePrint = () => {
    const content = printRef.current.innerHTML;
    const win     = window.open('','_blank');
    if (!win) { alert("Brauzer yangi oynani ochmadi. Chop etish uchun ruxsat bering."); return; }
    win.document.write(`
      <html><head><title>Akt sverka - ${modalSource}</title>
      <style>
        body { font-family: Times New Roman, serif; margin:30px; color:#000; font-size:13px; }
        h2 { text-align:center; margin:0 0 4px; } h2 + p { text-align:center; margin:2px 0 12px; }
        table { width:100%; border-collapse:collapse; margin:8px 0; }
        th,td { border:1px solid #000; padding:4px 7px; font-size:11px; text-align:left; }
        .n { text-align:right; white-space:nowrap; } tfoot td { font-weight:bold; }
        .sign { display:flex; justify-content:space-between; margin-top:40px; }
      </style></head><body>${content}</body></html>
    `);
    win.document.close();
    win.print();
  };

  const renderAkt = () => {
    if (!modalSource) return null;
    // Akt sverkaga FAQAT tasdiqlangan yuklar kiradi. Zavod qarzi (supplierDebtOf)
    // ham aynan shunday hisoblanadi — akt zavodga beriladigan hujjat, ikki xil
    // raqam chiqishi mumkin emas. Tartib: sana bo'yicha eski → yangi.
    const mine = recvRows.filter(r => sameName(r.source, modalSource));
    const rows = sortByDateDesc(mine.filter(r => !r.pending)).reverse();
    const pend = mine.filter(r => r.pending);
    const tonsOf = (l) => l.reduce((s, r) => s + Number(r.tons || 0), 0);
    const sumOf  = (l) => l.reduce((s, r) => s + Number(r.tons || 0) * Number(r.pricePerTon || 0), 0);
    return (
      <Modal title={`${modalSource} bilan akt`} wide="xl" onClose={() => setModalSource(null)}>
        <p>{rows.length} ta yuk, {fmtT(tonsOf(rows))} tonna, {fmt(sumOf(rows))} so'm.{pend.length > 0 && <> Tekshirilmagan {pend.length} ta yuk ({fmtT(tonsOf(pend))} tonna, {fmt(sumOf(pend))} so'm) aktga kirmaydi.</>}</p>
        <div className="pg-go"><button className="btn" onClick={handlePrint}>Chop etish</button></div>
        <div ref={printRef} className="ak">
          <h2>Akt sverka</h2>
          <p>Tashkilot: {appSettings?.appName || 'SEMENT KORXONA'}<br />Zavod: <b>{modalSource}</b>, tuzilgan kuni: <b>{todayFull()}</b></p>
          <table>
            <thead><tr><th>#</th><th>Sana</th><th>Marka</th><th>Mashina</th><th>Zavoddan chiqqan vaqti</th><th className="n">Tonna</th><th className="n">1 tonna narxi</th><th className="n">Summa</th><th>To'lov</th><th>Karta nomi</th><th>Izoh</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}><td>{i + 1}</td><td>{r.date}</td><td>{r.brand || '—'}</td><td>{r.vehicleNo || '—'}</td><td>{r.factoryTime || '—'}</td>
                  <td className="n">{fmtT(r.tons)}</td><td className="n">{r.pricePerTon ? fmt(r.pricePerTon) : '—'}</td><td className="n">{fmt(Number(r.tons || 0) * Number(r.pricePerTon || 0))}</td>
                  <td>{chName(r.paymentChannel)}</td><td>{r.cardName || '—'}</td><td>{r.izoh || '—'}</td></tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={5}>Jami</td><td className="n">{fmtT(tonsOf(rows))}</td><td /><td className="n">{fmt(sumOf(rows))} so'm</td><td colSpan={3} /></tr></tfoot>
          </table>
          <div className="sign"><span>Mas'ul: _______________</span><span>Zavod: _______________</span></div>
        </div>
      </Modal>
    );
  };

  // ── Excel fayl: qo'shishdan oldin ko'rsatish ──────────────────────────────
  const renderImport = () => {
    if (!importRows) return null;
    const m = matchImport(importRows, recvRows);
    const noTicket = importRows.filter(r => !String(r.contractNo || '').trim()).length;
    const isAdmin = currentUser?.role === 'admin';
    const nothing = !m.yangi.length && !takeFix.size;
    return (
      <Modal title="Zavod fayli" wide="xl" onClose={() => setImportRows(null)}>
        <div className="im">
          <b>{m.yangi.length > 0 ? `${m.yangi.length} ta yangi yuk qo'shiladi.` : "Yangi yuk yo'q."}</b>{m.bor > 0 && <> {m.bor} tasi dasturda bor, qayta qo'shilmaydi.</>}
          {m.farq.length > 0 && <p>Zavod faylida boshqacha yozilgan. Qaysi biri to'g'ri bo'lsa, belgilang:</p>}
          {m.farq.map(x => (
            <label key={x.row.id}>
              <input type="checkbox" checked={takeFix.has(x.row.id)} disabled={!isAdmin}
                onChange={() => setTakeFix(p => { const n = new Set(p); if (n.has(x.row.id)) n.delete(x.row.id); else n.add(x.row.id); return n; })} />
              <span>{x.row.vehicleNo}, {x.row.date}: {x.price && <>narxi bizda {fmt(x.row.pricePerTon)}, faylda <b>{fmt(x.file.pricePerTon)}</b>. </>}{x.tons && <>tonnasi bizda {fmtT(x.row.tons)}, faylda <b>{fmtT(x.file.tons)}</b>. </>}Fayldagisini olish</span>
            </label>
          ))}
          {m.farq.length > 0 && !isAdmin && <p>Buni faqat rahbar o'zgartira oladi.</p>}
          {m.faylda_yoq.length > 0 && <p>Dasturda bor, lekin zavod faylida yo'q: {m.faylda_yoq.slice(0, 8).map(r => `${r.vehicleNo || 'raqamsiz'} (${fmtT(r.tons)} tonna, ${r.date})`).join(', ')}{m.faylda_yoq.length > 8 && ` va yana ${m.faylda_yoq.length - 8} ta`}. Zavoddan so'rang.</p>}
        </div>
        {/* Tiket raqami odatda butun fayl uchun BITTA bo'ladi. Faylda bo'lmasa shu yerdan
            hammasiga qo'yiladi — aks holda birja bilan solishtirib bo'lmaydi. */}
        {noTicket > 0 && <>
          <p>{noTicket} ta yukda tiket raqami yo'q. Raqamsiz yuk birja bilan solishtirilmaydi.</p>
          <div className="ld-p">
            <label>Tiket raqami<input value={bulkContract} onChange={e => setBulkContract(e.target.value)} placeholder="masalan A26007338" /></label>
            <button className="btn q" onClick={() => {
              const v = bulkContract.trim();
              if (!v) { alert('Tiket raqamini yozing.'); return; }
              setImportRows(rows => rows.map(r => String(r.contractNo || '').trim() ? r : ({ ...r, contractNo: v })));
            }}>Raqami yo'qlariga qo'yish</button>
          </div>
        </>}
        <div className="pg-go">
          {!nothing && <button className="btn" onClick={confirmImport}>{m.yangi.length > 0 ? `${m.yangi.length} ta yukni qo'shish` : 'Tuzatish'}</button>}
          <button className="btn q" onClick={() => setImportRows(null)}>{nothing ? 'Yopish' : 'Bekor qilish'}</button>
        </div>
        <table className="tb">
          <thead><tr><th>Mashina</th><th>Zavod</th><th>Marka</th><th>Sana</th><th>Tiket</th><th className="n">Tonna</th><th className="n">1 tonna narxi</th><th className="n">Summa</th></tr></thead>
          {/* Katta fayl to'liq chizilsa brauzer qotadi: birinchi 200 qator ko'rinadi, hammasi qo'shiladi */}
          <tbody>
            {importRows.slice(0, PREVIEW_MAX).map((r, i) => (
              <tr key={i}>
                <td className="h">{r.vehicleNo || 'Raqamsiz'}</td><td data-l="Zavod">{r.source}</td><td className={r.brand ? '' : 'e'} data-l="Marka">{r.brand || '—'}</td><td data-l="Sana">{r.date || '—'}</td>
                <td data-l="Tiket" className={r.contractNo ? '' : 'bad'}>{r.contractNo || "yo'q"}</td>
                <td className="n" data-l="Tonna">{fmtT(r.tons)}</td><td className="n" data-l="1 tonna narxi">{r.pricePerTon ? fmt(r.pricePerTon) : '—'}</td><td className="n big" data-l="Summa">{r.summa ? fmt(r.summa) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>Fayldagi {importRows.length} ta yuk</td><td colSpan={4} /><td className="n" data-l="Tonna">{fmtT(importRows.reduce((s, r) => s + Number(r.tons || 0), 0))}</td><td /><td className="n" data-l="Summa">{fmt(importRows.reduce((s, r) => s + Number(r.tons || 0) * Number(r.pricePerTon || 0), 0))}</td></tr></tfoot>
        </table>
        {importRows.length > PREVIEW_MAX && <p>Yana {importRows.length - PREVIEW_MAX} ta yuk bu yerda ko'rsatilmadi, ular ham qo'shiladi.</p>}
      </Modal>
    );
  };

  // ── Yukni tekshirib qabul qilish ──────────────────────────────────────────
  const renderVerify = () => {
    if (!verifyRow) return null;
    const v = verifyRow, src = cementTypeOfBrand(v.brand);
    const set = (patch) => setVerifyRow({ ...v, ...patch });
    const total = parseNum(v.tons);
    const left = total - splits.reduce((s, sp) => s + parseNum(sp.tons), 0);
    return (
      <Modal title="Yukni tekshirish" wide onClose={closeVerify}>
        <p>{v.date}{v.vehicleNo && `, ${v.vehicleNo}`}. Zavod yozganini haqiqiy yuk bilan solishtiring, xato bo'lsa shu yerda tuzating.</p>
        <div className="ld-p">
          <label className="c">Zavod<input value={v.source} onChange={e => set({ source: e.target.value })} /></label>
          <label>Tonna<input type="number" step="0.001" value={v.tons} onChange={e => set({ tons: e.target.value })} /></label>
          <label>1 tonna narxi<MoneyInput value={v.pricePerTon} onChange={e => set({ pricePerTon: e.target.value })} /></label>
        </div>
        <div className="ld-p">
          {/* Marka o'zgarsa sement turi ham qayta aniqlanadi; xodim turni o'zi tanlagan bo'lsa (typeTouched) tegilmaydi */}
          <label>Marka<input value={v.brand} onChange={e => { const brand = e.target.value; set({ brand, cementType: v.typeTouched ? v.cementType : cementTypeOfBrand(brand).type }); }} /></label>
          <label>Sement turi
            <select value={v.cementType || ''} onChange={e => set({ cementType: e.target.value, typeTouched: true })}>
              <option value="">Tanlang</option>
              {cementTypes.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label>Tiket raqami<input value={v.contractNo || ''} onChange={e => set({ contractNo: e.target.value })} placeholder="masalan A26007338" /></label>
          {warehouses.length > 1 && (
            <label>Ombor<select value={v.warehouseId || myWh} onChange={e => set({ warehouseId: e.target.value })}>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          )}
        </div>
        {!v.cementType ? <p className="bad">Sement turini tanlang. Dastur eslab qoladi, keyingi safar o'zi qo'yadi.</p>
          : !v.typeTouched && src.type === v.cementType && src.source !== 'map' && <p>Sement turini dastur markaga qarab taxmin qildi. To'g'riligini ko'ring.</p>}
        <p className="ks-s">Zavodga <b>{fmt(total * parseNum(v.pricePerTon))} so'm</b> qarz yoziladi. Kassadan pul chiqmaydi.</p>

        <h2 className="rt-h">Yuk kimga ketdi?</h2>
        {splits.map(sp => {
          const sum = parseNum(sp.tons) * parseNum(sp.pricePerTon);
          return (
            <div key={sp.id} className="rt-s">
              <div className="ks-h"><b>{sp.type === 'mijoz' ? 'Mijozga' : 'Kilolab sotish uchun omborga'}</b><button type="button" className="rb-n" onClick={() => removeSplit(sp.id)}>Olib tashlash</button></div>
              <div className="ld-p">
                {sp.type === 'mijoz' && <label className="c">Mijoz<CustomerSelect value={sp.customer} onChange={val => updateSplit(sp.id, 'customer', val)} placeholder="Ismini yozing" width="100%" /></label>}
                <label>Tonna<input type="number" step="0.001" value={sp.tons} onChange={e => updateSplit(sp.id, 'tons', e.target.value)} /></label>
                {sp.type === 'mijoz' && <>
                  <label>1 tonna narxi<MoneyInput value={sp.pricePerTon} onChange={e => updateSplit(sp.id, 'pricePerTon', e.target.value)} /></label>
                  <label>To'lov<select value={sp.paymentChannel} onChange={e => updateSplit(sp.id, 'paymentChannel', e.target.value)}>{SALE_PAY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                </>}
              </div>
              {sp.type === 'sklad' && parseNum(sp.tons) > 0 && <p>{fmt(parseNum(sp.tons) * 1000)} kg bo'ladi.</p>}
              {/* Mijoz tanlangan zahoti avansi va qarzi ko'rinadi — xodim yoddan bilishi shart emas */}
              {sp.type === 'mijoz' && sp.customer && (
                <CustBalance advance={advanceBalanceOf(sp.customer)} debt={debtBalanceOf(sp.customer)} sum={sum} channel={sp.paymentChannel} autoAvans={sp.autoAvans} />
              )}
              {sp.type === 'mijoz' && sum > 0 && <p>Jami <b>{fmt(sum)} so'm</b></p>}
            </div>
          );
        })}
        <div className="pg-go rt-g">
          <button type="button" className="btn q" onClick={() => addSplit('mijoz')}>{splits.length ? "Yana mijoz qo'shish" : 'Mijozga yozish'}</button>
          <button type="button" className="btn q" onClick={() => addSplit('sklad')}>Kilolab sotishga</button>
        </div>
        {left < -0.001 ? <p className="bad">Yukda {fmtT(total)} tonna bor, siz {fmtT(total - left)} tonna yozdingiz.</p>
          : left > 0.05 ? (
            <label className="im-c">
              <input type="checkbox" checked={!!v.toStock} onChange={e => set({ toStock: e.target.checked })} />
              <span><b>Qolgan {fmtT(left)} tonna omborga tushdi</b> ({whNameOf(v.warehouseId || myWh)})<br />Belgilamasangiz, "Egasiz yuklar"da turadi va kimga ketgani so'raladi.</span>
            </label>
          ) : splits.length > 0 && <p>Yuk to'liq yozildi.</p>}
        <div className="pg-go rt-g">
          <button className="btn" onClick={confirmVerify}>Qabul qilish</button>
          <button className="btn q" onClick={closeVerify}>Bekor qilish</button>
        </div>
      </Modal>
    );
  };

  const ch = (k) => e => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="pg">
      <p className="rb-say">
        {filtered.length === recvRows.length ? 'Hammasi bo\'lib' : "Ro'yxatda"} <b>{fmtT(totalTons)} tonna</b> yuk, <b>{fmt(totalSum)} so'm</b>.
        {pendingCount > 0 && <> <b className="bad">{pendingCount} ta yuk tekshirilmagan.</b></>}
      </p>

      <div className="pg-bar">
        <button className="btn" onClick={() => fileRef.current.click()}>Zavod faylini yuklash</button>
        <button className="btn q" aria-expanded={addOpen} onClick={() => setAddOpen(!addOpen)}>Qo'lda yozish</button>
        {currentUser?.role === 'admin' && <button className="btn q" onClick={() => setPriceFix('yangi')}>Zavod narxi o'zgardi</button>}
        <button className="rb-n" onClick={downloadTemplate}>Namuna fayl olish</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleFileChange} style={{ display: 'none' }} />
      </div>
      {priceFix && <PriceFix preset={Array.isArray(priceFix) ? priceFix : null} onClose={() => setPriceFix(null)} />}

      {addOpen && (
        <form className="pg-f" onSubmit={handleAdd}>
          <div className="ks-h"><h2>Zavoddan yuk keldi</h2>
            <label className="ks-w">Kim yozyapti
              <select value={currentWorker} onChange={e => setCurrentWorker(e.target.value)}><option value="">Tanlang</option>{(workers || []).map(w => <option key={w.id} value={w.name}>{w.name}</option>)}</select>
            </label>
          </div>
          <div className="ld-p">
            <label className="c">Zavod<SupplierSelect value={form.source} onChange={val => setForm({ ...form, source: val })} placeholder="Nomini yozing" width="100%" required /></label>
            <label>Mashina<input value={form.vehicleNo} onChange={ch('vehicleNo')} placeholder="01 A 123 BC" /></label>
            <label>Tonna<input type="number" step="0.001" value={form.tons} onChange={ch('tons')} required /></label>
            <label>1 tonna narxi<MoneyInput value={form.pricePerTon} onChange={ch('pricePerTon')} placeholder="masalan 620 000" /></label>
          </div>
          <div className="ld-p">
            {/* Marka yozilganda sement turi o'zi qo'yiladi (Sozlamalardagi "Marka → tur"); qo'lda tanlansa — tegilmaydi */}
            <label>Marka<input value={form.brand} onChange={e => { const brand = e.target.value; setForm(f => ({ ...f, brand, cementType: f.typeTouched ? f.cementType : cementTypeOfBrand(brand).type })); }} /></label>
            <label>Sement turi<select value={form.cementType} onChange={e => setForm({ ...form, cementType: e.target.value, typeTouched: true })}><option value="">Tanlang</option>{cementTypes.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
            {/* Bir tiketga ketma-ket bir necha mashina keladi — qo'shgandan keyin ham maydonda qoladi */}
            <label>Tiket raqami<input value={form.contractNo} onChange={ch('contractNo')} placeholder="masalan A26007338" /></label>
            <label>Zavodga to'lov<select value={form.paymentChannel} onChange={ch('paymentChannel')}>{TOLOV.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            {warehouses.length > 1 && <label>Ombor<select value={form.warehouseId || myWh} onChange={ch('warehouseId')}>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
          </div>
          <div className="ld-p">
            <label>Karta nomi<input value={form.cardName} onChange={ch('cardName')} /></label>
            <label>Zavoddan chiqqan vaqti<input value={form.factoryTime} onChange={ch('factoryTime')} placeholder="22.12.2026 10:30" /></label>
            <label className="c">Izoh<input value={form.izoh} onChange={ch('izoh')} /></label>
          </div>
          <div className="pg-go"><button type="submit" className="btn">Yukni yozish</button>{parseNum(form.tons) * parseNum(form.pricePerTon) > 0 && <b>{fmt(parseNum(form.tons) * parseNum(form.pricePerTon))} so'm</b>}</div>
        </form>
      )}

      <div className="chips">
        <button className={!only ? 'on' : ''} onClick={() => setOnly('')}>Hamma yuklar <i>{recvRows.length}</i></button>
        {(pendingCount > 0 || only === 'pending') && <button className={only === 'pending' ? 'on' : ''} onClick={() => setOnly('pending')}>Tekshirilmagan <i>{pendingCount}</i></button>}
        {(openMap.size > 0 || only === 'open') && <button className={only === 'open' ? 'on' : ''} onClick={() => setOnly('open')}>Mijozi yozilmagan <i>{openMap.size}</i></button>}
      </div>
      <div className="pg-bar">
        <input type="search" list="recv-ticket-list" value={filterContract} onChange={e => setFilterContract(e.target.value)} placeholder="Tiket yoki mashina raqami" />
        <datalist id="recv-ticket-list">{contractList.map(c => <option key={c} value={c} />)}</datalist>
        <select aria-label="Zavod" value={filterSource} onChange={e => setFilterSource(e.target.value)}><option value="">Hamma zavodlar</option>{sourceList.map(s => <option key={s} value={s}>{s}</option>)}</select>
        {brandList.length > 0 && <select aria-label="Marka" value={filterBrand} onChange={e => setFilterBrand(e.target.value)}><option value="">Hamma markalar</option>{brandList.map(b => <option key={b} value={b}>{b}</option>)}</select>}
        <ExcelExport
          filename="Olingan_tonna"
          sheetName="Olingan tonna"
          title="Olingan tonna hisoboti"
          columns={[
            { header: 'Sana', value: r => r.date },
            { header: 'Manbaa (zavod)', value: r => r.source },
            { header: 'Shartnoma / Tiket', value: r => contractOf(r) },
            { header: 'Marka', value: r => r.brand || '' },
            { header: 'Sement turi', value: r => r.cementType || '' },
            { header: 'Mashina №', value: r => r.vehicleNo || '' },
            { header: 'Tonna', value: r => Number(r.tons || 0) },
            { header: 'Narx (1 tn)', value: r => Number(r.pricePerTon || 0) },
            { header: 'Jami summa', value: r => Number(r.tons || 0) * Number(r.pricePerTon || 0) },
            { header: "To'lov usuli", value: r => chName(r.paymentChannel) },
            { header: 'Karta nomi', value: r => r.cardName || '' },
            { header: 'Vaqt (zavod)', value: r => r.factoryTime || '' },
            { header: 'Xodim', value: r => r.worker || '' },
          ]}
          rows={sortedFiltered}
        />
      </div>
      <DateRangeFilter value={range} onChange={setRange} />

      {/* Ommaviy o'chirish — faqat Sozlamalarda ruxsat berilgan bo'lsa */}
      {bulkOn && filtered.length > 0 && (
        <div className="pg-go rt-b">
          <label><input type="checkbox" checked={allPageSelected} onChange={toggleAllPage} /> Shu betdagi hammasini belgilash</label>
          {selected.size > 0 && <button className="btn q bad" onClick={handleBulkDelete}>{selected.size} ta yukni o'chirish</button>}
        </div>
      )}

      {filtered.length === 0 ? <p className="sh-ok">{recvRows.length ? 'Bunday yuk topilmadi.' : "Hali yuk yozilmagan. Zavod faylini yuklang yoki qo'lda yozing."}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Zavod</th><th>Sana</th><th>Mashina</th><th className="n">Tonna</th><th className="n">1 tonna narxi</th><th className="n">Summa</th><th>Kimga ketdi</th><th /></tr></thead>
            <tbody>
              {paged.map(r => {
                const s = Number(r.tons || 0) * Number(r.pricePerTon || 0);
                const focused = isFocused(r.id);
                const buyers = buyersOf.get(r.id) || [];
                const left = openMap.get(r.id);
                return (
                  <tr key={r.id} ref={focused ? focusRef : null} className={focused ? 'fc' : ''}>
                    <td className="h">
                      {bulkOn && <input type="checkbox" className="rt-c" aria-label="Belgilash" checked={selected.has(r.id)} onChange={() => toggleSelect(r.id)} />}
                      <button className="rb-n" onClick={() => setModalSource(r.source)}>{r.source || "Nomi yo'q"}</button>
                      <small>{[r.brand || r.cementType, contractOf(r) && `tiket ${contractOf(r)}`].filter(Boolean).join(', ')}</small>
                    </td>
                    <td data-l="Sana">{r.date}{r.worker && <small>{r.worker}</small>}</td>
                    <td data-l="Mashina">{r.vehicleNo || '—'}</td>
                    <td className="n big" data-l="Tonna">{fmtT(r.tons)}</td>
                    <td className="n" data-l="1 tonna narxi">{r.pricePerTon ? fmt(r.pricePerTon) : '—'}</td>
                    <td className="n big" data-l="Summa">{s ? fmt(s) : '—'}</td>
                    <td data-l="Kimga ketdi"><div className="rt-w">
                      {r.pending ? <span className="bad">Tekshirilmagan</span> : <>
                        {buyers.slice(0, 2).join(', ')}{buyers.length > 2 && ` va yana ${buyers.length - 2} ta`}
                        {left > 0 ? <small className="bad">{fmtT(left)} tonnasi yozilmagan</small> : (r.toStock || skladSourceIds.has(r.id)) ? <small>Omborga tushgan</small> : buyers.length === 0 && '—'}
                      </>}
                    </div></td>
                    <td className="a"><div className="rb-b">
                      {r.pending && <button onClick={() => openVerify(r)}>Tekshirish</button>}
                      <button onClick={() => setEditRecv({ ...r })}>Tuzatish</button>
                      {/* O'chirish menyu ichida: qo'l tegib ketsa yuk o'chib, qoldiq buzilmasin */}
                      <div className="pg-m">
                        <button className="q" aria-expanded={menuId === r.id} onClick={() => setMenuId(menuId === r.id ? null : r.id)}>Yana</button>
                        {menuId === r.id && <><i onClick={() => setMenuId(null)} /><div>
                          <button onClick={() => { setMenuId(null); setModalSource(r.source); }}>Zavod bilan akt</button>
                          <button className="bad" onClick={() => handleRowDelete(r)}>O'chirish</button>
                        </div></>}
                      </div>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td>{filtered.length} ta yuk</td><td colSpan={2} /><td className="n" data-l="Tonna">{fmtT(totalTons)}</td><td /><td className="n" data-l="Summa">{fmt(totalSum)}</td><td colSpan={2} /></tr></tfoot>
          </table>
          <Paginator total={filtered.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}

      {renderAkt()}
      {renderImport()}
      {renderVerify()}
      {editRecv && (
        <RecvEditModal
          row={editRecv}
          warehouses={warehouses}
          myWh={myWh}
          cementTypesList={cementTypes}
          resolveBrandType={cementTypeOfBrand}
          onLearnBrandType={learnBrandType}
          sales={salesRows.filter(s => s.recvId === editRecv.id)}
          onSave={(recvFields, sale) => {
            // Rad etilsa (masalan tonna sotilganidan kam) oyna yopilmaydi, sotuv ham o'zgarmaydi
            if (!updateRecvRow(editRecv.id, recvFields, true)) return false;
            const was = sale && salesRows.find(s => s.id === sale.id);
            const touched = was && Object.keys(sale.fields).some(k => String(sale.fields[k] ?? '') !== String(was[k] ?? ''));
            if (touched && !updateSaleRow(sale.id, sale.fields)) return false;
            updateRecvRow(editRecv.id, recvFields);
            setEditRecv(null);
            return true;
          }}
          onClose={() => setEditRecv(null)}
        />
      )}
    </div>
  );
}

// ── Mijozning avans / qarz holati (yuk yozish oynasida) ──────────────────────
// Summa kiritilgach "qanchasi avansdan yopiladi, qanchasi qarzga qoladi" oldindan ko'rinadi.
function CustBalance({ advance, debt, sum, channel, autoAvans }) {
  const isCredit = channel === 'avans' || channel === 'nasiya';
  const fromAdv  = isCredit ? Math.min(advance, sum) : 0;
  const toDebt   = isCredit ? Math.max(0, sum - fromAdv) : 0;
  return (
    <p className={`ks-s ${debt > 0 ? 'q' : ''}`}>
      {debt > 0 && <><b>Bizga {fmt(debt)} so'm qarz.</b> </>}
      {advance > 0 && <>Puli bizda {fmt(advance)} so'm. </>}
      {!(advance > 0) && !(debt > 0) && "Qarzi yo'q. "}
      {autoAvans && channel === 'avans' && "To'lov avansidan qilib qo'yildi. "}
      {isCredit && sum > 0 && <>Shu yukdan {fromAdv > 0 && <>avansidan {fmt(fromAdv)} so'm yopiladi, </>}{toDebt > 0 ? <>{fmt(toDebt)} so'm qarzga yoziladi.</> : 'qarz qolmaydi.'}</>}
      {!isCredit && advance > 0 && "Pulni hozir olmayotgan bo'lsangiz, \"Avansidan\"ni tanlang."}
    </p>
  );
}

// ── Yukni tuzatish ───────────────────────────────────────────────────────────
function RecvEditModal({ row, warehouses, myWh, onSave, onClose, sales, cementTypesList, resolveBrandType, onLearnBrandType }) {
  // Tiket bo'sh bo'lsa "Karta nomi" dan, tur bo'sh bo'lsa markadan taklif qilinadi.
  const [f, setF]   = useState({
    ...row,
    contractNo: String(row?.contractNo || '').trim() || ticketFromCard(row?.cardName),
    cementType: row?.cementType || resolveBrandType(row?.brand).type,
  });
  const [sf, setSf] = useState(sales.length === 1 ? { ...sales[0] } : null);
  const sv = v => e => setF(p => ({ ...p, [v]: e.target.value }));
  const ss = v => e => setSf(p => ({ ...p, [v]: e.target.value }));
  const handle = e => {
    e.preventDefault();
    const recvFields = { source: f.source, brand: f.brand, tons: f.tons, pricePerTon: f.pricePerTon, vehicleNo: f.vehicleNo, cardName: f.cardName, factoryTime: f.factoryTime, paymentChannel: f.paymentChannel, warehouseId: f.warehouseId, izoh: f.izoh, cementType: f.cementType, contractNo: f.contractNo || '' };
    const sale = sf ? { id: sf.id, fields: { customer: sf.customer, pricePerTon: sf.pricePerTon, paymentChannel: sf.paymentChannel, note: sf.note } } : null;
    if (onSave(recvFields, sale)) onLearnBrandType(f.brand, f.cementType);
  };
  return (
    <Modal title="Yukni tuzatish" wide onClose={onClose}>
      <p>{row.date}. {!f.pending && "Tonna yoki narx o'zgarsa, zavodga qarzimiz ham o'zgaradi."}</p>
      <form onSubmit={handle}>
        <div className="ld-p">
          <label className="c">Zavod<input value={f.source || ''} onChange={sv('source')} required /></label>
          <label>Mashina<input value={f.vehicleNo || ''} onChange={sv('vehicleNo')} /></label>
          <label>Tonna<input type="number" step="0.001" value={f.tons || ''} onChange={sv('tons')} required /></label>
          <label>1 tonna narxi<MoneyInput value={f.pricePerTon || ''} onChange={sv('pricePerTon')} /></label>
        </div>
        <div className="ld-p">
          <label>Marka<input value={f.brand || ''} onChange={e => { const brand = e.target.value; setF(p => ({ ...p, brand, cementType: p.typeTouched ? p.cementType : resolveBrandType(brand).type })); }} /></label>
          <label>Sement turi<select value={f.cementType || ''} onChange={e => setF(p => ({ ...p, cementType: e.target.value, typeTouched: true }))}><option value="">Tanlang</option>{cementTypesList.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
          <label>Tiket raqami<input value={f.contractNo || ''} onChange={sv('contractNo')} placeholder="masalan A26007338" /></label>
          <label>Zavodga to'lov<select value={f.paymentChannel || 'bank'} onChange={sv('paymentChannel')}>{TOLOV.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {warehouses?.length > 1 && <label>Ombor<select value={f.warehouseId || myWh} onChange={sv('warehouseId')}>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
        </div>
        <div className="ld-p">
          <label>Karta nomi<input value={f.cardName || ''} onChange={sv('cardName')} /></label>
          <label>Zavoddan chiqqan vaqti<input value={f.factoryTime || ''} onChange={sv('factoryTime')} /></label>
          <label className="c">Izoh<input value={f.izoh || ''} onChange={sv('izoh')} /></label>
        </div>
        {sf && (
          <>
            <h2 className="rt-h">Shu yukdan sotilgani</h2>
            <p>{sf.customer}ga {fmtT(sf.tons)} tonna, {fmt(parseNum(sf.tons) * parseNum(sf.pricePerTon))} so'm.</p>
            <div className="ld-p">
              <label className="c">Mijoz<input value={sf.customer || ''} onChange={ss('customer')} required /></label>
              <label>1 tonna narxi<MoneyInput value={sf.pricePerTon || ''} onChange={ss('pricePerTon')} /></label>
              <label>To'lov<select value={sf.paymentChannel || 'naqd'} onChange={ss('paymentChannel')}>{SALE_PAY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="c">Izoh<input value={sf.note || ''} onChange={ss('note')} /></label>
            </div>
          </>
        )}
        {sales.length > 1 && <p>Bu yuk {sales.length} ta mijozga bo'lingan: {sales.map(s => `${s.customer} ${fmtT(s.tons)} t`).join(', ')}. Ularni "Yuk taqsimlash" sahifasida tuzating.</p>}
        <div className="pg-go"><button type="submit" className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
      </form>
    </Modal>
  );
}
