import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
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
import { useFocusRow, FOCUS_STYLE } from '../lib/useFocusRow';
import { ticketFromCard, ticketKey } from '../lib/birjaRecon';
import { matchImport } from '../lib/loadControl';
import PriceFix from '../components/PriceFix';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(3); };
const todayFull = () => {
  const d = new Date();
  return [String(d.getDate()).padStart(2,'0'), String(d.getMonth()+1).padStart(2,'0'), d.getFullYear()].join('.');
};

const XODIMLAR = ['Botir aka','Alisher aka','Ganisher aka','Sharofidin','Saloh','Qosim','Anvarjon'];
// Zavoddan yuk 99% holatda bank o'tkazmasi bilan olinadi — bank birinchi
// (formada standart tanlov ham shu).
const TOLOV    = [
  { v:'bank',  latn:'Bank',  cyrl:'Банк'  },
  { v:'naqd',  latn:'Naqd',  cyrl:'Нақд'  },
  { v:'click', latn:'Click', cyrl:'Клик'  },
];

const L = {
  import_btn:   { latn:'Excel yuklash',         cyrl:'Excel юклаш'          },
  shablon:      { latn:"Shablon yuklab olish",   cyrl:'Шаблон юклаб олиш'   },
  qoshish:      { latn:"Qo'shish",               cyrl:'Қўшиш'               },
  manbaa:       { latn:'Manbaa (zavod)',          cyrl:'Манба (завод)'        },
  marka:        { latn:'Sement markasi',          cyrl:'Семент маркаси'       },
  mashina:      { latn:'Mashina №',              cyrl:'Машина №'             },
  tonna:        { latn:'Tonna',                  cyrl:'Тонна'                },
  narx:         { latn:'Narx (1 tn)',             cyrl:'Нарх (1 тн)'          },
  jami:         { latn:'Jami summa',             cyrl:'Жами сумма'           },
  tolov:        { latn:"To'lov usuli",           cyrl:'Тўлов усули'          },
  karta:        { latn:'Karta nomi',             cyrl:'Карта номи'           },
  sana:         { latn:'Sana',                   cyrl:'Сана'                 },
  vaqt:         { latn:'Vaqt (zavod)',            cyrl:'Вақт (завод)'         },
  xodim:        { latn:'Xodim',                  cyrl:'Ходим'                },
  izoh:         { latn:'Izoh',                   cyrl:'Изоҳ'                 },
  jami_ton:     { latn:'Jami tonna',             cyrl:'Жами тонна'           },
  jami_summa:   { latn:'Jami summa',             cyrl:'Жами сумма'           },
  jami_lbl:     { latn:'JAMI',                   cyrl:'ЖАМИ'                 },
  yoq:          { latn:'Yozuv topilmadi.',        cyrl:'Ёзув топилмади.'      },
  filter_manbaa:{ latn:'Manbaa:',                cyrl:'Манба:'               },
  filter_marka: { latn:'Marka:',                 cyrl:'Марка:'               },
  hammasi:      { latn:'Hammasi',                cyrl:'Ҳаммаси'              },
  preview:      { latn:'Preview (import)',        cyrl:'Превью (импорт)'      },
  import_ok:    { latn:"Barchasini qo'shish",    cyrl:'Барчасини қўшиш'      },
  import_close: { latn:'Bekor qilish',           cyrl:'Бекор қилиш'          },
  akt_title:    { latn:'Akt Sverka',             cyrl:'Акт Сверка'           },
  akt_kim:      { latn:'Tashkilot: SEMENT KORXONA', cyrl:'Ташкилот: СЕМЕНТ КОРХОНА' },
  akt_manbaa:   { latn:'Manbaa (zavod):',        cyrl:'Манба (завод):'       },
  akt_sana:     { latn:'Tuzilgan:',              cyrl:'Тузилган:'            },
  akt_qoldi:    { latn:'QOLDIQ QARZ:',           cyrl:'ҚОЛДИҚ ҚАРЗ:'        },
  akt_kassa:    { latn:'Mas\'ul: _______________', cyrl:'Масъул: _______________' },
  akt_zavod:    { latn:'Zavod: _______________', cyrl:'Завод: _______________' },
  chop:         { latn:'Chop etish',             cyrl:'Чоп этиш'             },
  yopish:       { latn:'Yopish',                 cyrl:'Ёпиш'                 },
  tarixi:       { latn:'Yetkazma tarixi va Akt Sverka', cyrl:'Етказма тарихи ва Акт Сверка' },
  tolash:       { latn:"To'lash",                cyrl:'Тўлаш'                },
  ochirish:     { latn:"O'chirish",              cyrl:'Ўчириш'               },
};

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

export default function RecvTons({ lang }) {
  const {
    recvRows, addRecvRow, updateRecvRow, deleteRecvRow, importRecvRows, verifyRecvRow,
    addSaleRow, updateSaleRow, addSupplier,
    currentWorker, setCurrentWorker,
    warehouses, defaultWhId, currentUser, appSettings,
    skladRows, addSkladKirim,
    salesRows, skladSourceIds,
    cementTypes, cementTypeOfBrand, learnBrandType,
    advanceBalanceOf, debtRows, custRef,
  } = useData();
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
  const [menuId, setMenuId] = useState(null);   // "⋮" menyusi ochiq qator
  const [menuPos, setMenuPos] = useState(null); // menyu ekrandagi joyi (portal)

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
          factoryTime: row[6] ? String(row[6]).trim() : '',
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

  const addSplit = (type) => setSplits(p => [...p, { id: Date.now(), type, customer: '', tons: '', pricePerTon: '', paymentChannel: 'naqd' }]);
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

  let filtered = recvRows;
  if (filterSource) filtered = filtered.filter(r => sameName(r.source, filterSource));
  if (filterBrand)  filtered = filtered.filter(r => r.brand  === filterBrand);
  // Tiket bo'yicha izlash: to'liq raqamni yozish shart emas — bo'lagi ham
  // yetadi ("10163"). Katta-kichik harf va "-", bo'sh joy farqi hisobga olinmaydi.
  if (filterContract) {
    const q = ticketKey(filterContract);
    filtered = filtered.filter(r => ticketKey(contractOf(r)).includes(q));
  }
  filtered = filterByRange(filtered, range); // sanadan–sanagacha

  const totalTons = filtered.reduce((s,r) => s + Number(r.tons||0), 0);
  const totalSum  = filtered.reduce((s,r) => s + Number(r.tons||0)*Number(r.pricePerTon||0), 0);
  useEffect(() => { setPage(1); setSelected(new Set()); }, [filterSource, filterBrand, filterContract, range.from, range.to]);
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

  // ── Akt Sverka chop etish ─────────────────────────────────────────────────
  const handlePrint = () => {
    const content = printRef.current.innerHTML;
    const win     = window.open('','_blank');
    win.document.write(`
      <html><head><title>Akt Sverka - ${modalSource}</title>
      <style>
        body { font-family: Times New Roman, serif; margin:30px; color:#000; font-size:13px; }
        h2 { text-align:center; text-transform:uppercase; margin-bottom:4px; }
        table { width:100%; border-collapse:collapse; margin:8px 0; }
        th,td { border:1px solid #000; padding:4px 7px; font-size:11px; }
        th { background:#f1f5f9; font-weight:bold; }
        .total-row { background:#ffff00; font-weight:bold; }
        .sign { display:flex; justify-content:space-between; margin-top:40px; }
        @media print { button { display:none; } }
      </style></head><body>${content}</body></html>
    `);
    win.document.close();
    win.print();
  };

  // ── Modal: manbaa tarixi + Akt Sverka ────────────────────────────────────
  const renderModal = () => {
    if (!modalSource) return null;
    // Akt sverkaga FAQAT tasdiqlangan yuklar kiradi. Zavod qarzi
    // (supplierDebtOf) ham aynan shunday hisoblanadi — ilgari bu yerda
    // tasdiqlanmagan (pending) yuklar ham qo'shilib, aktdagi "JAMI"
    // "Zavod qarzlari" bo'limidagi summadan farq qilardi. Akt zavodga
    // beriladigan hujjat, ikki xil raqam chiqishi mumkin emas.
    // Aktda yetkazmalar sana bo'yicha (eski → yangi) turadi: zavod bilan
    // solishtirishda qatorlar kiritilish tartibida sakrab ketmasin.
    const srcRows   = sortByDateDesc(
      recvRows.filter(r => sameName(r.source, modalSource) && !r.pending)
    ).reverse();
    const srcPending = recvRows.filter(r => sameName(r.source, modalSource) && r.pending);
    const pendTons  = srcPending.reduce((s,r) => s+Number(r.tons||0), 0);
    const pendSum   = srcPending.reduce((s,r) => s+Number(r.tons||0)*Number(r.pricePerTon||0), 0);
    const totTons   = srcRows.reduce((s,r) => s+Number(r.tons||0), 0);
    const totSum    = srcRows.reduce((s,r) => s+Number(r.tons||0)*Number(r.pricePerTon||0), 0);

    return (
      <div style={{
        position:'fixed', top:0, left:0, width:'100%', height:'100%',
        background:'rgba(0,0,0,0.5)', zIndex:1000,
        display:'flex', alignItems:'flex-start', justifyContent:'center',
        paddingTop:30, boxSizing:'border-box', overflowY:'auto',
      }} onClick={e => { if(e.target===e.currentTarget) setModalSource(null); }}>
        <div style={{
          background:'#fff', border:'2px solid #0b5cad',
          width:'95%', maxWidth:960, maxHeight:'90vh', overflowY:'auto',
          boxShadow:'4px 4px 16px rgba(0,0,0,0.4)',
        }}>
          {/* Header */}
          <div style={{ background:'#0b5cad', color:'#fff', padding:'8px 14px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <b style={{ fontSize:14 }}>{L.tarixi[lang]}: {modalSource}</b>
            <div style={{ display:'flex', gap:6 }}>
              <button onClick={handlePrint} style={{ ...btnS, background:'#006600', color:'#fff', fontWeight:'bold' }}>
                🖨 {L.chop[lang]}
              </button>
              <button onClick={() => setModalSource(null)} style={{ ...btnS, background:'#cc0000', color:'#fff' }}>
                ✕ {L.yopish[lang]}
              </button>
            </div>
          </div>

          {/* Printable */}
          <div ref={printRef} style={{ padding:'16px 20px', fontFamily:'Tahoma, sans-serif', fontSize:13 }}>
            <h2 style={{ textAlign:'center', fontSize:16, margin:'0 0 4px' }}>{L.akt_title[lang]}</h2>
            <p style={{ textAlign:'center', margin:'2px 0 10px', fontSize:12, color:'#555' }}>
              {L.akt_kim[lang]}<br/>
              {L.akt_manbaa[lang]} <b>{modalSource}</b> &nbsp;|&nbsp;
              {L.akt_sana[lang]} <b>{todayFull()}</b>
            </p>

            {/* Yetkazmalar jadvali */}
            <p style={{ fontWeight:'bold', marginBottom:4 }}>Yetkazilgan sementlar:</p>
            <table style={{ width:'100%', borderCollapse:'collapse', marginBottom:12 }}>
              <thead>
                <tr style={{ background:'#f1f5f9' }}>
                  <th style={thS}>#</th>
                  <th style={thS}>{L.sana[lang]}</th>
                  <th style={thS}>{L.marka[lang]}</th>
                  <th style={thS}>{L.mashina[lang]}</th>
                  <th style={thS}>{L.vaqt[lang]}</th>
                  <th style={{ ...thS, textAlign:'right' }}>{L.tonna[lang]}</th>
                  <th style={{ ...thS, textAlign:'right' }}>{L.narx[lang]}</th>
                  <th style={{ ...thS, textAlign:'right' }}>{L.jami[lang]}</th>
                  <th style={thS}>{L.tolov[lang]}</th>
                  <th style={thS}>{L.karta[lang]}</th>
                  <th style={thS}>{L.izoh[lang]}</th>
                </tr>
              </thead>
              <tbody>
                {srcRows.map((r, i) => {
                  const s = Number(r.tons||0)*Number(r.pricePerTon||0);
                  return (
                    <tr key={r.id} style={{ background: i%2===0?'#fff':'#f5f5f5' }}>
                      <td style={tdS}>{i+1}</td>
                      <td style={tdS}>{r.date}</td>
                      <td style={{ ...tdS, fontWeight:'bold', color:'#0b5cad' }}>{r.brand||'—'}</td>
                      <td style={tdS}>{r.vehicleNo||'—'}</td>
                      <td style={{ ...tdS, fontSize:11 }}>{r.factoryTime||'—'}</td>
                      <td style={{ ...tdS, textAlign:'right', fontWeight:'bold', fontFamily:'monospace' }}>{fmtT(r.tons)}</td>
                      <td style={{ ...tdS, textAlign:'right', fontFamily:'monospace' }}>{r.pricePerTon?fmt(r.pricePerTon):'—'}</td>
                      <td style={{ ...tdS, textAlign:'right', fontWeight:'bold', color:'#006699', fontFamily:'monospace' }}>{s?fmt(s):'—'}</td>
                      <td style={tdS}>{r.paymentChannel||'—'}</td>
                      <td style={{ ...tdS, fontSize:11 }}>{r.cardName||'—'}</td>
                      <td style={tdS}>{r.izoh||'—'}</td>
                    </tr>
                  );
                })}
                {/* Jami */}
                <tr style={{ background:'#fffde8', fontWeight:'bold' }}>
                  <td colSpan={5} style={{ ...tdS, textAlign:'right' }}>JAMI:</td>
                  <td style={{ ...tdS, textAlign:'right', fontFamily:'monospace' }}>{fmtT(totTons)} tn</td>
                  <td style={tdS}></td>
                  <td style={{ ...tdS, textAlign:'right', color:'#006699', fontFamily:'monospace' }}>{fmt(totSum)}</td>
                  <td colSpan={3} style={tdS}></td>
                </tr>
                {/* Tasdiqlanmagan yuklar aktdan tashqarida — lekin yashirilmaydi */}
                {pendTons > 0 && (
                  <tr style={{ background:'#fffde7', color:'#d97706' }}>
                    <td colSpan={5} style={{ ...tdS, textAlign:'right' }}>
                      🟡 Tasdiqlanmagan (aktga kirmagan):
                    </td>
                    <td style={{ ...tdS, textAlign:'right', fontFamily:'monospace' }}>{fmtT(pendTons)} tn</td>
                    <td style={tdS}></td>
                    <td style={{ ...tdS, textAlign:'right', fontFamily:'monospace' }}>{fmt(pendSum)}</td>
                    <td colSpan={3} style={tdS}></td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Umumiy hisob */}
            <table style={{ borderCollapse:'collapse', marginBottom:20 }}>
              <tbody>
                <tr>
                  <td style={{ border:'1px solid #999', padding:'6px 14px', background:'#f0f8ff' }}>
                    <b style={{ color:'#0b5cad' }}>Jami olingan tonna:</b>
                  </td>
                  <td style={{ border:'1px solid #999', padding:'6px 14px', background:'#f0f8ff', fontFamily:'monospace', fontWeight:'bold', color:'#0b5cad' }}>
                    {fmtT(totTons)} tn
                  </td>
                  <td style={{ border:'2px solid #006699', padding:'6px 14px', background:'#006699' }}>
                    <b style={{ color:'#fff' }}>JAMI SUMMA:</b>
                  </td>
                  <td style={{ border:'2px solid #006699', padding:'8px 16px', background:'#f0f8ff', fontFamily:'monospace', fontWeight:'bold', color:'#006699', fontSize:16 }}>
                    {fmt(totSum)} so'm
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Imzo */}
            <div style={{ display:'flex', justifyContent:'space-between', marginTop:30, paddingTop:10, borderTop:'1px solid #999' }}>
              <span style={{ fontSize:13 }}>{L.akt_kassa[lang]}</span>
              <span style={{ fontSize:13 }}>{L.akt_zavod[lang]}</span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ── Excel import preview modali ───────────────────────────────────────────
  const renderImportPreview = () => {
    if (!importRows) return null;
    const totTn = importRows.reduce((s,r) => s+Number(r.tons||0), 0);
    const totSm = importRows.reduce((s,r) => s+(Number(r.tons||0)*Number(r.pricePerTon||0)), 0);
    return (
      <div style={{
        position:'fixed', top:0, left:0, width:'100%', height:'100%',
        background:'rgba(0,0,0,0.6)', zIndex:2000,
        display:'flex', alignItems:'flex-start', justifyContent:'center',
        paddingTop:20, boxSizing:'border-box', overflowY:'auto',
      }}>
        <div style={{ background:'#fff', border:'2px solid #006600', width:'95%', maxWidth:1000, maxHeight:'90vh', overflowY:'auto', boxShadow:'4px 4px 16px rgba(0,0,0,0.5)' }}>
          <div style={{ background:'#006600', color:'#fff', padding:'8px 14px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <b style={{ fontSize:14 }}>📊 {L.preview[lang]} — {importRows.length} ta yozuv</b>
            <div style={{ display:'flex', gap:6 }}>
              <button onClick={confirmImport} style={{ ...btnS, background:'#fff', color:'#006600', fontWeight:'bold', border:'2px solid #006600' }}>
                ✅ {L.import_ok[lang]}
              </button>
              <button onClick={() => setImportRows(null)} style={{ ...btnS, background:'#cc0000', color:'#fff' }}>
                ✕ {L.import_close[lang]}
              </button>
            </div>
          </div>
          <div style={{ padding:'12px 16px' }}>
            {(() => {
              const m = matchImport(importRows, recvRows);
              if (!m.bor && !m.farq.length && !m.faylda_yoq.length) return null;
              return (
                <div className="im">
                  <b>{m.yangi.length} ta yangi yuk qo'shiladi.</b>{m.bor > 0 && <> {m.bor} tasi dasturda bor, qayta qo'shilmaydi.</>}
                  {m.farq.length > 0 && <p>Zavod faylida boshqacha yozilgan. Qaysi biri to'g'ri bo'lsa, belgilang:</p>}
                  {m.farq.map(x => (
                    <label key={x.row.id}>
                      <input type="checkbox" checked={takeFix.has(x.row.id)} disabled={currentUser?.role !== 'admin'}
                        onChange={() => setTakeFix(p => { const n = new Set(p); if (n.has(x.row.id)) n.delete(x.row.id); else n.add(x.row.id); return n; })} />
                      <span>{x.row.vehicleNo}, {x.row.date}: {x.price && <>narxi bizda {fmt(x.row.pricePerTon)}, faylda <b>{fmt(x.file.pricePerTon)}</b>. </>}{x.tons && <>tonnasi bizda {fmtT(x.row.tons)}, faylda <b>{fmtT(x.file.tons)}</b>. </>}Fayldagisini olish</span>
                    </label>
                  ))}
                  {m.farq.length > 0 && currentUser?.role !== 'admin' && <p>Buni faqat rahbar o'zgartira oladi.</p>}
                  {m.faylda_yoq.length > 0 && <p>Dasturda bor, lekin zavod faylida yo'q: {m.faylda_yoq.slice(0, 8).map(r => `${r.vehicleNo || 'raqamsiz'} (${fmtT(r.tons)} tonna, ${r.date})`).join(', ')}{m.faylda_yoq.length > 8 && ` va yana ${m.faylda_yoq.length - 8} ta`}. Zavoddan so'rang.</p>}
                </div>
              );
            })()}
            {/* Shartnoma (tiket) raqami odatda butun fayl uchun BITTA bo'ladi
                (bir tiket bo'yicha bir necha mashina keladi). Faylda ustun
                bo'lmasa, shu yerdan barchasiga birdan qo'yiladi — aks holda
                birja bilan solishtirish uchun kalit bo'lmay qolardi. */}
            <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap',
                          marginBottom:10, padding:'8px 12px', background:'#e0f2f1',
                          border:'1px solid #4db6ac', borderRadius:6 }}>
              <b style={{ fontSize:12, color:'#00695c' }}>📄 Shartnoma / Tiket №:</b>
              <input
                value={bulkContract}
                onChange={e => setBulkContract(e.target.value)}
                placeholder="masalan A26007338"
                style={{ ...inp, width:180, fontWeight:'bold' }}
              />
              <button
                onClick={() => {
                  const v = bulkContract.trim();
                  if (!v) { alert('Shartnoma raqamini kiriting.'); return; }
                  setImportRows(rows => rows.map(r => ({ ...r, contractNo: v })));
                }}
                style={{ ...btnS, background:'#00695c', color:'#fff', fontWeight:'bold' }}
              >
                Barchasiga qo'yish
              </button>
              <span style={{ fontSize:11, color:'#00695c' }}>
                {importRows.filter(r => !String(r.contractNo || '').trim()).length > 0
                  ? `⚠️ ${importRows.filter(r => !String(r.contractNo || '').trim()).length} ta qatorda shartnoma raqami yo'q — birja solishtiruviga kirmaydi`
                  : '✓ Barcha qatorlarda shartnoma raqami bor'}
              </span>
            </div>
            <table className="data-table" style={{ width:'100%', fontSize:12 }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{L.manbaa[lang]}</th>
                  <th>{L.marka[lang]}</th>
                  <th>{L.mashina[lang]}</th>
                  <th>Shartnoma №</th>
                  <th style={{ textAlign:'right' }}>{L.tonna[lang]}</th>
                  <th style={{ textAlign:'right' }}>{L.narx[lang]}</th>
                  <th style={{ textAlign:'right' }}>{L.jami[lang]}</th>
                  <th>{L.vaqt[lang]}</th>
                  <th>{L.karta[lang]}</th>
                </tr>
              </thead>
              <tbody>
                {/* Katta fayl (mingdan ortiq qator) to'liq chizilsa brauzer
                    qotib qolardi. Ko'rish uchun birinchi 200 qator yetarli —
                    JAMI qatori baribir butun fayl bo'yicha hisoblanadi va
                    import ham hamma qatorni oladi. */}
                {importRows.slice(0, PREVIEW_MAX).map((r, i) => (
                  <tr key={i} style={{ background: i%2===0?'#f0fff0':'#fff' }}>
                    <td style={{ textAlign:'center', color:'#888', fontSize:11 }}>{i+1}</td>
                    <td style={{ fontWeight:'bold', color:'#0b5cad', fontSize:11 }}>{r.source}</td>
                    <td style={{ color:'#006699' }}>{r.brand}</td>
                    <td style={{ fontSize:11 }}>{r.vehicleNo}</td>
                    <td style={{ fontSize:11, fontWeight:'bold', color: r.contractNo ? '#00695c' : '#d97706' }}>
                      {r.contractNo || '⚠ yo‘q'}
                    </td>
                    <td style={{ textAlign:'right', fontWeight:'bold', fontFamily:'monospace' }}>{fmtT(r.tons)}</td>
                    <td style={{ textAlign:'right', fontFamily:'monospace' }}>{r.pricePerTon?fmt(r.pricePerTon):'—'}</td>
                    <td style={{ textAlign:'right', fontWeight:'bold', color:'#006699', fontFamily:'monospace' }}>{r.summa?fmt(r.summa):'—'}</td>
                    <td style={{ fontSize:10, color:'#555' }}>{r.factoryTime}</td>
                    <td style={{ fontSize:10 }}>{r.cardName}</td>
                  </tr>
                ))}
                {importRows.length > PREVIEW_MAX && (
                  <tr>
                    <td colSpan={10} style={{ textAlign:'center', fontSize:12, color:'#d97706', background:'#fff8e1', padding:'8px' }}>
                      … yana {importRows.length - PREVIEW_MAX} ta qator ko'rsatilmadi (hammasi import qilinadi)
                    </td>
                  </tr>
                )}
                <tr style={{ background:'#ffff00', fontWeight:'bold' }}>
                  <td colSpan={5} style={{ textAlign:'right' }}>JAMI:</td>
                  <td style={{ textAlign:'right', fontFamily:'monospace' }}>{fmtT(totTn)} tn</td>
                  <td></td>
                  <td style={{ textAlign:'right', fontFamily:'monospace' }}>{fmt(totSm)}</td>
                  <td colSpan={2}></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const inp = { padding:'3px 6px', fontFamily:'Tahoma, sans-serif', fontSize:12, border:'2px inset #ffffff' };
  const btnS = { padding:'3px 12px', fontFamily:'Tahoma, sans-serif', fontSize:12, cursor:'pointer', border:'2px outset #ffffff', background:'#f1f5f9' };

  return (
    <div style={{ fontFamily:'Tahoma, Verdana, Arial, sans-serif', fontSize:13 }}>

      {/* ── Excel import va shablon tugmalar ── */}
      <div style={{ display:'flex', gap:6, marginBottom:10, alignItems:'center', flexWrap:'wrap' }}>
        <button
          onClick={() => fileRef.current.click()}
          style={{ ...btnS, background:'#006600', color:'#fff', fontWeight:'bold', fontSize:13, padding:'4px 16px' }}
        >
          📂 {L.import_btn[lang]}
        </button>
        <button
          onClick={downloadTemplate}
          style={{ ...btnS, background:'#005599', color:'#fff', fontWeight:'bold', fontSize:13, padding:'4px 16px' }}
        >
          📋 {L.shablon[lang]}
        </button>
        {priceFix && <PriceFix preset={Array.isArray(priceFix) ? priceFix : null} onClose={() => setPriceFix(null)} />}
        <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleFileChange} style={{ display:'none' }} />
        {currentUser?.role === 'admin' && (
          <button onClick={() => setPriceFix('yangi')} style={{ ...btnS, background:'#fff', color:'#141619', fontWeight:'bold', fontSize:13, padding:'4px 16px' }}>Zavod narxi o'zgardi</button>
        )}
        <span style={{ fontSize:11, color:'#666', marginLeft:4 }}>
          · Zavod bergan Excel faylni yuklang → preview → tasdiqlang
        </span>
      </div>

      {/* ── Qo'lda qo'shish formasi ── */}
      <details style={{ marginBottom:12 }}>
        <summary style={{ cursor:'pointer', fontWeight:'bold', color:'#0b5cad', padding:'4px 0', userSelect:'none' }}>
          ✏️ Qo'lda qo'shish (kengaytirish uchun bosing)
        </summary>
        <form onSubmit={handleAdd} style={{ display:'flex', gap:5, marginTop:8, alignItems:'center', flexWrap:'wrap' }}>
          <SupplierSelect value={form.source} onChange={val=>setForm({...form,source:val})} placeholder={L.manbaa[lang]} width={140} accentColor="#00695c" required />
          {/* Shartnoma (tiket) raqami — birja bilan solishtirish kaliti.
              Odatda bir tiket bo'yicha ketma-ket bir necha mashina keladi,
              shuning uchun qo'shgandan keyin ham maydonda qolib turadi. */}
          <input placeholder="Shartnoma / Tiket №" value={form.contractNo}
            onChange={e=>setForm({...form,contractNo:e.target.value})}
            style={{ ...inp, width:150, fontWeight:'bold', color:'#00695c' }} title="Birja shartnomasi (tiket) raqami" />
          {/* Marka yozilganda sement turi o'zi qo'yiladi (Sozlamalardagi
              "Marka → tur" jadvali). Xodim turni qo'lda o'zgartirsa —
              typeTouched — keyin markaga qarab qayta yozilmaydi. */}
          <input placeholder={L.marka[lang]}   value={form.brand}
            onChange={e=>{ const brand = e.target.value;
              setForm(f => ({ ...f, brand, cementType: f.typeTouched ? f.cementType : cementTypeOfBrand(brand).type })); }}
            style={{ ...inp, width:130 }} />
          <select value={form.cementType} onChange={e=>setForm({...form,cementType:e.target.value,typeTouched:true})} style={{ ...inp, width:130, color: form.cementType ? '#4a148c' : '#999' }} title="Sement turi">
            <option value="">— tur —</option>
            {cementTypes.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <input placeholder={L.mashina[lang]} value={form.vehicleNo} onChange={e=>setForm({...form,vehicleNo:e.target.value})} style={{ ...inp, width:100 }} />
          <input type="number" placeholder={L.tonna[lang]} value={form.tons} onChange={e=>setForm({...form,tons:e.target.value})} style={{ ...inp, width:90 }} required />
          <MoneyInput placeholder={L.narx[lang]}  value={form.pricePerTon} onChange={e=>setForm({...form,pricePerTon:e.target.value})} style={{ ...inp, width:110 }} />
          {warehouses.length > 1 && (
            <select value={form.warehouseId || myWh} onChange={e=>setForm({...form,warehouseId:e.target.value})} style={{ ...inp, fontWeight:'bold', color:'#166534' }} title="Qaysi skladga">
              {warehouses.map(w => <option key={w.id} value={w.id}>🏬 {w.name}</option>)}
            </select>
          )}
          <select value={form.paymentChannel} onChange={e=>setForm({...form,paymentChannel:e.target.value})} style={inp}>
            {TOLOV.map(t=><option key={t.v} value={t.v}>{t[lang==='cyrl'?'cyrl':'latn']}</option>)}
          </select>
          <input placeholder={L.karta[lang]}  value={form.cardName}   onChange={e=>setForm({...form,cardName:e.target.value})}   style={{ ...inp, width:110 }} />
          <input placeholder={L.vaqt[lang]}   value={form.factoryTime} onChange={e=>setForm({...form,factoryTime:e.target.value})} style={{ ...inp, width:120 }} />
          <input placeholder={L.izoh[lang]}   value={form.izoh}       onChange={e=>setForm({...form,izoh:e.target.value})}       style={{ ...inp, width:130 }} />
          <select value={currentWorker} onChange={e=>setCurrentWorker(e.target.value)}
            style={{ ...inp, color:currentWorker?'#0b5cad':'#999', fontWeight:currentWorker?'bold':'normal' }}>
            <option value="">— xodim —</option>
            {XODIMLAR.map(x=><option key={x} value={x}>{x}</option>)}
          </select>
          <button type="submit" style={{ ...inp, border:'2px outset #ffffff', cursor:'pointer', background:'#0b5cad', color:'#fff', fontWeight:'bold', padding:'3px 14px' }}>
            {L.qoshish[lang]}
          </button>
        </form>
      </details>

      {/* ── Statistika kartochkalar ── */}
      <table style={{ borderCollapse:'collapse', marginBottom:10 }}>
        <tbody>
          <tr>
            <td style={{ border:'1px solid #999', padding:'5px 14px', background:'#f0f8ff', textAlign:'center', minWidth:160 }}>
              <div style={{ fontSize:11, fontWeight:'bold', color:'#0b5cad' }}>{L.jami_ton[lang]}</div>
              <div style={{ fontSize:15, fontWeight:'bold', color:'#0b5cad', fontFamily:'monospace' }}>{fmtT(totalTons)} tn</div>
            </td>
            <td style={{ border:'1px solid #999', padding:'5px 14px', background:'#f0fff0', textAlign:'center', minWidth:180 }}>
              <div style={{ fontSize:11, fontWeight:'bold', color:'#006600' }}>{L.jami_summa[lang]}</div>
              <div style={{ fontSize:15, fontWeight:'bold', color:'#006600', fontFamily:'monospace' }}>{fmt(totalSum)} so'm</div>
            </td>
            <td style={{ border:'1px solid #999', padding:'5px 14px', background:'#fffde8', textAlign:'center', minWidth:140 }}>
              <div style={{ fontSize:11, fontWeight:'bold', color:'#996600' }}>Manbaalar soni</div>
              <div style={{ fontSize:15, fontWeight:'bold', color:'#996600' }}>{sourceList.length} ta</div>
            </td>
          </tr>
        </tbody>
      </table>

      {/* ── Sana oralig'i filtri ── */}
      <DateRangeFilter value={range} onChange={setRange} color="#0b5cad" />

      {/* ── Filter paneli ── */}
      <table style={{ borderCollapse:'collapse', marginBottom:8 }}>
        <tbody>
          <tr>
            <td style={{ paddingRight:5, fontWeight:'bold', fontSize:12 }}>{L.filter_manbaa[lang]}</td>
            <td style={{ paddingRight:4 }}>
              <select value={filterSource} onChange={e=>setFilterSource(e.target.value)} style={{ ...inp }}>
                <option value="">{L.hammasi[lang]}</option>
                {sourceList.map(s=><option key={s} value={s}>{s}</option>)}
              </select>
            </td>
            <td style={{ paddingLeft:10, paddingRight:5, fontWeight:'bold', fontSize:12 }}>{L.filter_marka[lang]}</td>
            <td style={{ paddingRight:4 }}>
              <select value={filterBrand} onChange={e=>setFilterBrand(e.target.value)} style={{ ...inp }}>
                <option value="">{L.hammasi[lang]}</option>
                {brandList.map(b=><option key={b} value={b}>{b}</option>)}
              </select>
            </td>
            <td style={{ paddingLeft:10, paddingRight:5, fontWeight:'bold', fontSize:12 }}>Tiket:</td>
            <td style={{ paddingRight:4 }}>
              {/* Tiketlar soni yuzlab — ro'yxatdan qidirgandan ko'ra yozib izlash
                  tez. datalist bilan mavjud raqamlar taklif ham qilinadi. */}
              <input
                list="recv-ticket-list"
                value={filterContract}
                onChange={e=>setFilterContract(e.target.value)}
                placeholder="tiket № izlash"
                style={{ ...inp, width:130 }}
              />
              <datalist id="recv-ticket-list">
                {contractList.map(c=><option key={c} value={c} />)}
              </datalist>
              {filterContract && (
                <button type="button" onClick={()=>setFilterContract('')}
                  style={{ marginLeft:4, border:'1px solid #bbb', background:'#fff', cursor:'pointer', borderRadius:3 }}>✕</button>
              )}
            </td>
            <td style={{ paddingLeft:10, color:'#666', fontSize:11 }}>
              ({filtered.length} ta yozuv)
            </td>
            <td style={{ paddingLeft:10 }}>
              <ExcelExport
                filename="Olingan_tonna"
                sheetName="Olingan tonna"
                title="Olingan tonna hisoboti"
                columns={[
                  { header: 'Sana', value: r => r.date },
                  { header: 'Manbaa (zavod)', value: r => r.source },
                  { header: 'Shartnoma / Tiket', value: r => contractOf(r) },
                  { header: 'Marka', value: r => r.brand || '' },
                  { header: 'Mashina №', value: r => r.vehicleNo || '' },
                  { header: 'Tonna', value: r => Number(r.tons || 0) },
                  { header: 'Narx (1 tn)', value: r => Number(r.pricePerTon || 0) },
                  { header: 'Jami summa', value: r => Number(r.tons || 0) * Number(r.pricePerTon || 0) },
                  { header: "To'lov usuli", value: r => r.paymentChannel || '' },
                  { header: 'Karta nomi', value: r => r.cardName || '' },
                  { header: 'Vaqt (zavod)', value: r => r.factoryTime || '' },
                  { header: 'Xodim', value: r => r.worker || '' },
                ]}
                rows={sortedFiltered}
              />
            </td>
          </tr>
        </tbody>
      </table>

      {/* ── Asosiy jadval ── */}
      {filtered.length === 0 ? (
        <p style={{ color:'#666', fontStyle:'italic' }}>{L.yoq[lang]}</p>
      ) : (
        <>
        {/* ── Ommaviy o'chirish paneli ──
            Sozlamalardagi "Ommaviy o'chirishga ruxsat" bandiga BOG'LANGAN.
            Ilgari panel ham, belgilash ustuni ham har doim chizilardi va
            sozlama hech narsani boshqarmasdi (o'chirilgan bo'lsa ham
            xodim yozuvlarni belgilab o'chira olardi). */}
        {bulkOn && (
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:6, padding:'6px 10px', background:'#fff3e0', border:'1px solid #ffcc80', borderRadius:6 }}>
          <span style={{ fontSize:12, color:'#d97706', fontWeight:'bold' }}>☑ Ommaviy o'chirish:</span>
          {selected.size > 0 ? (
            <>
              <button onClick={handleBulkDelete}
                style={{ fontSize:12, cursor:'pointer', background:'#dc2626', color:'#fff', border:'none', borderRadius:4, padding:'4px 14px', fontWeight:'bold' }}>
                🗑 {selected.size} ta yozuvni o'chirish
              </button>
              <button onClick={() => setSelected(new Set())}
                style={{ fontSize:11, cursor:'pointer', background:'#f1f5f9', border:'1px solid #ccc', borderRadius:4, padding:'3px 10px' }}>
                Bekor qilish
              </button>
            </>
          ) : (
            <span style={{ fontSize:11, color:'#888' }}>Qatorlarni belgilang (chap ustun)</span>
          )}
        </div>
        )}
        <div style={{ overflowX:'auto' }}>
          <table className="data-table" style={{ width:'100%', minWidth:1000 }}>
            <thead>
              <tr>
                {bulkOn && (
                  <th style={{ width:30, textAlign:'center' }}>
                    <input type="checkbox" checked={allPageSelected} onChange={toggleAllPage} title="Sahifadagi hammasini belgilash" />
                  </th>
                )}
                <th style={{ width:30 }}>#</th>
                <th style={{ width:85 }}>{L.sana[lang]}</th>
                <th style={{ width:160 }}>{L.manbaa[lang]}</th>
                <th style={{ width:110 }}>Shartnoma №</th>
                <th style={{ width:130 }}>{L.marka[lang]}</th>
                <th style={{ width:110 }}>Tur</th>
                <th style={{ width:90 }}>{L.mashina[lang]}</th>
                <th style={{ textAlign:'right', width:80 }}>{L.tonna[lang]}</th>
                <th style={{ textAlign:'right', width:110 }}>{L.narx[lang]}</th>
                <th style={{ textAlign:'right', width:130 }}>{L.jami[lang]}</th>
                <th style={{ width:70 }}>{L.tolov[lang]}</th>
                <th style={{ width:100 }}>{L.karta[lang]}</th>
                <th style={{ width:130, fontSize:11 }}>{L.vaqt[lang]}</th>
                <th style={{ width:80 }}>{L.xodim[lang]}</th>
                <th style={{ width:80 }}></th>
              </tr>
            </thead>
            <tbody>
              {paged.map((r, i) => {
                const s = Number(r.tons||0) * Number(r.pricePerTon||0);
                const absIdx = (page - 1) * PAGE_SIZE + i;
                const isSelected = selected.has(r.id);
                const focused = isFocused(r.id);
                return (
                  <tr key={r.id}
                    ref={focused ? focusRef : null}
                    style={focused
                      ? FOCUS_STYLE
                      : { background: isSelected ? '#fff3e0' : r.pending ? '#fff8c4' : (i%2===0?'#fff':'#f5f5f5') }}>
                    {bulkOn && (
                      <td style={{ textAlign:'center' }}>
                        <input type="checkbox" checked={isSelected} onChange={() => toggleSelect(r.id)} />
                      </td>
                    )}
                    <td style={{ textAlign:'center', color:'#888', fontSize:11 }}>
                      {r.pending ? <span title="Tekshirilmagan" style={{ color:'#d97706' }}>⚠</span> : filtered.length-absIdx}
                    </td>
                    <td style={{ fontSize:12 }}>{r.date}</td>
                    <td>
                      <button
                        onClick={() => setModalSource(r.source)}
                        style={{ background:'none', border:'none', cursor:'pointer', color:'#0b5cad', fontWeight:'bold', fontSize:12, padding:0, textDecoration:'underline' }}
                      >
                        {r.source}
                      </button>
                    </td>
                    {/* Tiket qatorda yozilmagan bo'lsa "Karta nomi" dan olinadi —
                        u ochroq rangda ko'rsatiladi (hali tasdiqlanmagan manba). */}
                    <td style={{ fontSize:11, fontWeight:'bold', color: r.contractNo ? '#00695c' : (contractOf(r) ? '#7aa8a2' : '#ccc') }}
                        title={!r.contractNo && contractOf(r) ? 'Karta nomidan olindi' : undefined}>
                      {contractOf(r) || '—'}
                    </td>
                    <td style={{ color:'#006699', fontWeight:'bold', fontSize:12 }}>{r.brand||'—'}</td>
                    <td style={{ fontSize:11, color: r.cementType ? '#4a148c' : '#bbb', fontWeight: r.cementType ? 'bold' : 'normal' }}>{r.cementType||'—'}</td>
                    <td style={{ fontSize:12 }}>{r.vehicleNo||'—'}</td>
                    <td style={{ textAlign:'right', fontWeight:'bold', fontFamily:'monospace' }}>{fmtT(r.tons)}</td>
                    <td style={{ textAlign:'right', fontFamily:'monospace' }}>{r.pricePerTon?fmt(r.pricePerTon):'—'}</td>
                    <td style={{ textAlign:'right', fontWeight:'bold', color:'#006699', fontFamily:'monospace', fontSize:13 }}>{s?fmt(s):'—'}</td>
                    <td style={{ fontSize:12 }}>{r.paymentChannel||'—'}</td>
                    <td style={{ fontSize:11, color:'#555' }}>{r.cardName||'—'}</td>
                    <td style={{ fontSize:10, color:'#555' }}>{r.factoryTime||'—'}</td>
                    <td style={{ fontSize:11, color:'#0b5cad', fontWeight:r.worker?'bold':'normal' }}>{r.worker||'—'}</td>
                    <td style={{ whiteSpace:'nowrap' }}>
                      {r.pending && (
                        <button
                          onClick={() => openVerify(r)}
                          title="Tekshirib tasdiqlash"
                          style={{ fontSize:11, cursor:'pointer', background:'#15803d', color:'#fff', border:'none', borderRadius:3, padding:'3px 8px', marginRight:4, fontWeight:'bold' }}
                        >✓ Tekshirish</button>
                      )}
                      {!r.pending && skladSourceIds.has(r.id) && (
                        <span title="Asosiy skladga (chakana) qo'shilgan" style={{ fontSize:11, color:'#15803d', fontWeight:'bold', marginRight:4 }}>📦✓</span>
                      )}
                      {!r.pending && salesRows.some(s => s.recvId === r.id) && (
                        <span title="Ulgurji sotilgan (birdan sotish)" style={{ fontSize:11, color:'#0b5cad', fontWeight:'bold', marginRight:4 }}>🛒✓</span>
                      )}
                      {/* Tasdiqlangan, lekin na sotilgan, na skladga o'tkazilgan
                          yuk — u ombor qoldig'ida turibdi. Ilgari bu holat
                          hech qanday belgiga ega emas edi va "egasiz" tonna
                          ko'zga tashlanmasdi. */}
                      {!r.pending && !skladSourceIds.has(r.id) && !salesRows.some(s => s.recvId === r.id) && (
                        <span title="Taqsimlanmagan — ombor qoldig'ida turibdi" style={{ fontSize:11, color:'#8d6e63', fontWeight:'bold', marginRight:4 }}>🏬</span>
                      )}
                      <button
                        onClick={() => setEditRecv({ ...r })}
                        title="Tahrirlash"
                        style={{ fontSize:11, cursor:'pointer', background:'#0b5cad', color:'#fff', border:'none', borderRadius:3, padding:'3px 7px', marginRight:4 }}
                      >✏️</button>
                      {/* Uch nuqta → menyu → "O'chirish" → tasdiq.
                          Menyu PORTAL orqali chiziladi: jadval "overflow-x:auto"
                          ichida turadi va oddiy absolute menyu shu quti bilan
                          KESILIB qolardi (pastki qatorlarda ko'rinmasdi). */}
                      <button
                        onClick={e => {
                          if (menuId === r.id) { setMenuId(null); return; }
                          const b = e.currentTarget.getBoundingClientRect();
                          setMenuPos({ top: b.bottom + 3, left: b.right });
                          setMenuId(r.id);
                        }}
                        title="Yana"
                        style={{ ...moreBtn, background: menuId === r.id ? '#e2e8f0' : '#f5f5f5' }}
                      >⋮</button>
                    </td>
                  </tr>
                );
              })}
              <tr style={{ background:'#ffff00', fontWeight:'bold' }}>
                {/* Belgilash ustuni bo'lganda jami qatorida ham bo'sh katak
                    kerak — aks holda raqamlar bir ustun chapga siljiydi. */}
                {bulkOn && <td></td>}
                <td colSpan={7} style={{ textAlign:'right' }}>{L.jami_lbl[lang]}</td>
                <td style={{ textAlign:'right', fontFamily:'monospace' }}>{fmtT(totalTons)} tn</td>
                <td></td>
                <td style={{ textAlign:'right', fontFamily:'monospace' }}>{fmt(totalSum)}</td>
                <td colSpan={5}></td>
              </tr>
            </tbody>
          </table>
          <Paginator total={filtered.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </div>
        </>
      )}

      {/* "⋮" menyusi — portal (jadval overflow qutisi kesib qo'ymasin) */}
      {menuId != null && menuPos && createPortal(
        <>
          <div onClick={() => setMenuId(null)} style={{ position:'fixed', inset:0, zIndex:5000 }} />
          <div style={{
            position:'fixed', top:menuPos.top, left:menuPos.left, transform:'translateX(-100%)', zIndex:5001,
            background:'#fff', border:'1px solid #ccc', borderRadius:4,
            boxShadow:'0 3px 12px rgba(0,0,0,0.22)', minWidth:140, overflow:'hidden',
          }}>
            <button
              onClick={() => { const r = recvRows.find(x => x.id === menuId); if (r) handleRowDelete(r); }}
              style={{
                display:'block', width:'100%', textAlign:'left', cursor:'pointer',
                padding:'9px 13px', fontSize:12.5, border:'none', whiteSpace:'nowrap',
                background:'#fff', color:'#dc2626', fontFamily:'Tahoma, sans-serif',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = '#ffebee'; }}
              onMouseLeave={e => { e.currentTarget.style.background = '#fff'; }}
            >
              🗑 O'chirish
            </button>
          </div>
        </>,
        document.body
      )}

      {renderModal()}
      {renderImportPreview()}
      {editRecv && (
        <RecvEditModal
          row={editRecv}
          warehouses={warehouses}
          myWh={myWh}
          cementTypesList={cementTypes}
          resolveBrandType={cementTypeOfBrand}
          onLearnBrandType={learnBrandType}
          linkedSale={salesRows.find(s => s.recvId === editRecv.id) || null}
          onSave={(recvFields, saleFields) => {
            updateRecvRow(editRecv.id, recvFields);
            if (saleFields) {
              const linked = salesRows.find(s => s.recvId === editRecv.id);
              if (linked) updateSaleRow(linked.id, saleFields);
            }
            setEditRecv(null);
          }}
          onClose={() => setEditRecv(null)}
        />
      )}

      {/* ── TEKSHIRISH (TASDIQLASH) MODALI ─────────────────────────────────── */}
      {verifyRow && createPortal(
        <div onClick={closeVerify} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:9000, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:16, overflowY:'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:8, width:'100%', maxWidth:480, marginTop:20, fontFamily:'Tahoma, sans-serif' }}>
            <div style={{ background:'#d97706', color:'#fff', padding:'12px 16px', borderRadius:'8px 8px 0 0', fontWeight:'bold' }}>
              ✓ Yetkazmani tekshirib tasdiqlash
            </div>
            <div style={{ padding:16, display:'flex', flexDirection:'column', gap:10 }}>
              <div style={{ fontSize:12, color:'#777' }}>Sana: {verifyRow.date} · {fmtT(verifyRow.tons)} tn</div>
              <Field label="Zavod / Manba *">
                <input value={verifyRow.source} onChange={e => setVerifyRow({ ...verifyRow, source: e.target.value })} style={vInp} placeholder="Zavod nomi" />
              </Field>
              <Field label="Marka">
                {/* Marka o'zgarsa sement turi ham qayta aniqlanadi — ikkalasi
                    bir narsani bildiradi, qo'lda mos qilib o'tirish shart emas.
                    Xodim turni ataylab boshqacha qilgan bo'lsa (typeTouched)
                    tegilmaydi. */}
                <input value={verifyRow.brand}
                  onChange={e => {
                    const brand = e.target.value;
                    setVerifyRow(v => ({ ...v, brand, cementType: v.typeTouched ? v.cementType : cementTypeOfBrand(brand).type }));
                  }}
                  style={vInp} placeholder="Sement markasi" />
              </Field>
              {/* Shartnoma (tiket) — birja solishtiruvi shu raqam bo'yicha ketadi */}
              <Field label="Shartnoma / Tiket №">
                <input value={verifyRow.contractNo || ''} onChange={e => setVerifyRow({ ...verifyRow, contractNo: e.target.value })} style={vInp} placeholder="masalan A26007338" />
              </Field>
              {/* Sement turi markadan avtomat keladi. Qayerdan kelgani ochiq
                  yozib qo'yiladi: jadvaldan (ishonchli) yoki taxmindan
                  (tasdiqlansa jadvalga yoziladi). Marka umuman tanilmasa —
                  qizil ogohlantirish: aynan shu holatda xodim adashardi. */}
              <Field label="Sement turi *">
                <select value={verifyRow.cementType || ''}
                  onChange={e => setVerifyRow({ ...verifyRow, cementType: e.target.value, typeTouched: true })}
                  style={{ ...vInp, borderColor: verifyRow.cementType ? '#ccc' : '#dc2626', fontWeight: 'bold' }}>
                  <option value="">— tanlang —</option>
                  {cementTypes.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                {(() => {
                  const src = cementTypeOfBrand(verifyRow.brand);
                  if (!verifyRow.cementType) {
                    return <div style={{ fontSize: 11, color: '#dc2626', marginTop: 3 }}>
                      ⚠️ "{verifyRow.brand || 'marka yo‘q'}" markasi hech qaysi turga biriktirilmagan — tanlang, keyingi safar avtomat qo'yiladi.
                    </div>;
                  }
                  if (verifyRow.typeTouched || src.type !== verifyRow.cementType) {
                    return <div style={{ fontSize: 11, color: '#d97706', marginTop: 3 }}>✍️ Qo'lda tanlandi — tasdiqlansa shu marka uchun eslab qolinadi.</div>;
                  }
                  return <div style={{ fontSize: 11, color: src.source === 'map' ? '#15803d' : '#ef6c00', marginTop: 3 }}>
                    {src.source === 'map' ? '✓ Markadan avtomat' : '≈ Markadan taxmin qilindi — to‘g‘ri bo‘lsa tasdiqlang'} ({verifyRow.brand})
                  </div>;
                })()}
              </Field>
              <div style={{ display:'flex', gap:10 }}>
                <Field label="Tonna *"><input type="number" value={verifyRow.tons} onChange={e => setVerifyRow({ ...verifyRow, tons: e.target.value })} style={vInp} /></Field>
                <Field label="Olish narxi (1 tn)"><MoneyInput value={verifyRow.pricePerTon} onChange={e => setVerifyRow({ ...verifyRow, pricePerTon: e.target.value })} style={vInp} /></Field>
              </div>
              {warehouses.length > 1 && (
                <Field label="Sklad">
                  <select value={verifyRow.warehouseId || myWh} onChange={e => setVerifyRow({ ...verifyRow, warehouseId: e.target.value })} style={vInp}>
                    {warehouses.map(w => <option key={w.id} value={w.id}>🏬 {w.name}</option>)}
                  </select>
                </Field>
              )}
              <div style={{ fontSize:12, color:'#004d40', background:'#e0f2f1', padding:8, borderRadius:4 }}>
                Tasdiqlangach: <b>{fmt(Number(verifyRow.tons||0)*Number(verifyRow.pricePerTon||0))} so'm</b> yetkazib beruvchiga <b>qarz</b> sifatida yoziladi. Kassadan pul yechilmaydi — to'lovni keyin "Yetkazib beruvchi qarzi" bo'limidan kiritasiz.
              </div>

              {/* ── Taqsimlash ── */}
              <div style={{ borderTop:'1px solid #ddd', paddingTop:10 }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
                  <span style={{ fontSize:13, fontWeight:'bold', color:'#444' }}>Taqsimlash</span>
                  <div style={{ display:'flex', gap:8 }}>
                    <button onClick={() => addSplit('mijoz')} style={{ display:'flex', alignItems:'center', gap:5, fontSize:12, fontWeight:'600', padding:'6px 13px', background:'linear-gradient(135deg,#0288d1,#01579b)', color:'#fff', border:'none', borderRadius:20, cursor:'pointer', boxShadow:'0 2px 5px rgba(1,87,155,0.35)' }}>🛒 Mijozga sotish</button>
                    <button onClick={() => addSplit('sklad')} style={{ display:'flex', alignItems:'center', gap:5, fontSize:12, fontWeight:'600', padding:'6px 13px', background:'linear-gradient(135deg,#6d4c41,#4e342e)', color:'#fff', border:'none', borderRadius:20, cursor:'pointer', boxShadow:'0 2px 5px rgba(78,52,46,0.35)' }}>🏗 Skladga</button>
                  </div>
                </div>
                {splits.length === 0 && (
                  /* Taqsimlanmagan yuk YO'QOLMAYDI — u ulgurji ombor
                     qoldig'iga qo'shiladi. Ilgari bu yerda shunchaki
                     "faqat tasdiqlash yoziladi" deb turardi va xodim
                     tonna qayerga ketganini bilmasdi. */
                  <div style={{ fontSize:12, color:'#d97706', background:'#fff3e0', border:'1px solid #ffcc80', borderRadius:6, padding:'8px 10px', lineHeight:1.6 }}>
                    <b>{fmtT(verifyRow.tons)} tonna</b> hali hech kimga yozilmagan. Mijozga ketgan bo'lsa, "Mijozga sotish"ni bosing.
                  </div>
                )}
                {splits.map(sp => (
                  <div key={sp.id} style={{ display:'flex', flexDirection:'column', gap:8, border:`1px solid ${sp.type==='mijoz' ? '#b3e5fc' : '#d7ccc8'}`, borderRadius:6, padding:8, marginBottom:8, background: sp.type==='mijoz' ? '#f5fbff' : '#fdf5f3' }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                      <span style={{ fontSize:12, fontWeight:'bold', color: sp.type==='mijoz' ? '#01579b' : '#4e342e' }}>
                        {sp.type==='mijoz' ? '🛒 Mijozga sotish' : '🏗 Asosiy skladga'}
                      </span>
                      <button onClick={() => removeSplit(sp.id)} style={{ fontSize:11, padding:'2px 7px', background:'#fff', border:'1px solid #ccc', borderRadius:4, cursor:'pointer', color:'#c00' }}>✕</button>
                    </div>
                    <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                      <Field label="Tonna *">
                        <input type="number" value={sp.tons} onChange={e => updateSplit(sp.id,'tons',e.target.value)} style={{ ...vInp, width:90 }} placeholder="0" />
                      </Field>
                      {sp.type==='mijoz' && (
                        <>
                          <div style={{ flex:2, minWidth:160 }}>
                            <Field label="Mijoz *">
                              <CustomerSelect value={sp.customer} onChange={val => updateSplit(sp.id,'customer',val)} placeholder="Mijoz..." width={'100%'} accentColor="#01579b" />
                            </Field>
                          </div>
                          <Field label="Narx (1 tn) *">
                            <MoneyInput value={sp.pricePerTon} onChange={e => updateSplit(sp.id,'pricePerTon',e.target.value)} style={{ ...vInp, width:110 }} placeholder="0" />
                          </Field>
                          <Field label="To'lov">
                            <select value={sp.paymentChannel} onChange={e => updateSplit(sp.id,'paymentChannel',e.target.value)} style={{ ...vInp, width:110 }}>
                              <option value="naqd">💵 Naqd</option>
                              <option value="bank">🏦 Bank</option>
                              <option value="click">📱 Click</option>
                              <option value="nasiya">⚠️ Nasiya</option>
                              {/* Avansdan: mijozning oldindan bergan pulidan
                                  yechiladi. addSaleRow buni allaqachon
                                  qo'llab-quvvatlaydi, faqat variant yo'q edi. */}
                              <option value="avans">🅰️ Avansdan</option>
                            </select>
                          </Field>
                        </>
                      )}
                    </div>
                    {sp.type==='sklad' && Number(sp.tons) > 0 && (
                      <div style={{ fontSize:11, color:'#4e342e' }}>{sp.tons} tn × 1000 = <b>{(Number(sp.tons)*1000).toLocaleString('ru-RU')} kg</b></div>
                    )}
                    {/* Mijoz tanlangan zahoti uning avansi va qarzi ko'rinadi —
                        xodim yoddan bilishi shart emas. */}
                    {sp.type==='mijoz' && sp.customer && (
                      <CustBalance
                        customer={sp.customer}
                        advance={advanceBalanceOf(sp.customer)}
                        debt={debtBalanceOf(sp.customer)}
                        sum={Number(sp.tons||0) * Number(sp.pricePerTon||0)}
                        channel={sp.paymentChannel}
                        autoAvans={sp.autoAvans}
                      />
                    )}
                    {sp.type==='mijoz' && Number(sp.tons) > 0 && Number(sp.pricePerTon) > 0 && (
                      <div style={{ fontSize:11, color:'#01579b' }}>Summa: <b>{fmt(Number(sp.tons)*Number(sp.pricePerTon))} so'm</b></div>
                    )}
                  </div>
                ))}
                {splits.length > 0 && (() => {
                  const total = Number(verifyRow.tons) || 0;
                  const used = splits.reduce((s,sp) => s + (Number(sp.tons)||0), 0);
                  const left = total - used;
                  return (
                    <div style={{ fontSize:12, padding:'5px 8px', borderRadius:4, background: Math.abs(left) < 0.001 ? '#e8f5e9' : left < 0 ? '#ffebee' : '#fff9c4', color: left < 0 ? '#c00' : '#555' }}>
                      Jami: <b>{total} tn</b> · Taqsimlangan: <b>{used} tn</b> · Qoldi: <b style={{ color: left < 0 ? '#c00' : left < 0.001 ? '#15803d' : '#d97706' }}>{left.toFixed(3)} tn</b>
                      {left > 0.001 && (
                        <div style={{ fontSize:11, color:'#8d6e63', marginTop:3 }}>
                          Taqsimlanmagan {left.toFixed(2)} tn → <b>"{whNameOf(verifyRow.warehouseId || myWh)}"</b> ombor qoldig'ida qoladi (hali sotilmagan).
                        </div>
                      )}
                      {left < -0.001 && (
                        <div style={{ fontSize:11, color:'#c00', marginTop:3 }}>
                          Yukda boridan {Math.abs(left).toFixed(2)} tn ORTIQ taqsimlanmoqda — ombor qoldig'i manfiyga tushadi.
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {parseNum(verifyRow.tons) - splits.reduce((s, sp) => s + parseNum(sp.tons), 0) > 0.05 && (
                <label className="im-c">
                  <input type="checkbox" checked={!!verifyRow.toStock} onChange={e => setVerifyRow({ ...verifyRow, toStock: e.target.checked })} />
                  <span><b>Qolgan yuk omborga tushdi</b><br />Belgilanmasa, u "Egasiz yuklar"da turadi va mijozga yozish so'raladi.</span>
                </label>
              )}
              <div style={{ display:'flex', gap:8, marginTop:4 }}>
                <button onClick={confirmVerify}
                  style={{ flex:1, padding:'9px 0', background:'#15803d', color:'#fff', border:'none', borderRadius:6, fontWeight:'bold', cursor:'pointer' }}>
                  ✓ Tasdiqlash
                </button>
                <button onClick={closeVerify} style={{ padding:'9px 16px', background:'#f1f5f9', border:'1px solid #ccc', borderRadius:6, cursor:'pointer' }}>Bekor</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

// ── Mijozning avans / qarz holati (taqsimlash oynasida) ──────────────────────
// Sotuvchi mijozning avansi borligini yoddan bilmaydi. Mijoz tanlangan zahoti
// shu qatorcha chiqadi va summa kiritilgach "qanchasi avansdan yopiladi,
// qanchasi qarzga qoladi" oldindan ko'rinadi.
function CustBalance({ advance, debt, sum, channel, autoAvans }) {
  const isCredit = channel === 'avans' || channel === 'nasiya';
  const fromAdv  = isCredit ? Math.min(advance, sum) : 0;
  const toDebt   = isCredit ? Math.max(0, sum - fromAdv) : 0;
  return (
    <div style={{ fontSize:11, background:'#fff', border:'1px solid #e2e8f0', borderRadius:4, padding:'6px 8px' }}>
      <div style={{ display:'flex', gap:12, flexWrap:'wrap', alignItems:'center' }}>
        <span style={{ color: advance > 0 ? '#00838f' : '#aaa', fontWeight: advance > 0 ? 'bold' : 'normal' }}>
          🅰️ Avans: {fmt(advance)} so'm
        </span>
        <span style={{ color: debt > 0 ? '#dc2626' : '#aaa', fontWeight: debt > 0 ? 'bold' : 'normal' }}>
          ⚠️ Qarz: {fmt(debt)} so'm
        </span>
        {advance <= 0 && debt <= 0 && <span style={{ color:'#15803d' }}>✓ Hisob toza</span>}
      </div>
      {autoAvans && channel === 'avans' && (
        <div style={{ color:'#00838f', marginTop:4 }}>
          Avansi borligi uchun to'lov turi <b>"Avansdan"</b> qilib qo'yildi — kerak bo'lsa o'zgartiring.
        </div>
      )}
      {isCredit && sum > 0 && (
        <div style={{ marginTop:4, color:'#555' }}>
          Avansdan yopiladi: <b style={{ color:'#00838f' }}>{fmt(fromAdv)}</b>
          {' · '}Qarzga qoladi: <b style={{ color: toDebt > 0 ? '#dc2626' : '#15803d' }}>{fmt(toDebt)}</b>
        </div>
      )}
      {!isCredit && advance > 0 && (
        <div style={{ color:'#d97706', marginTop:4 }}>
          Diqqat: mijozning avansi bor. Pulni hozir olmayotgan bo'lsangiz, <b>"Avansdan"</b> tanlang.
        </div>
      )}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display:'block', flex:1 }}>
      <span style={{ display:'block', fontSize:11, fontWeight:'bold', color:'#555', marginBottom:3 }}>{label}</span>
      {children}
    </label>
  );
}
const vInp = { width:'100%', boxSizing:'border-box', padding:'7px 9px', fontSize:13, border:'1px solid #ccc', borderRadius:4, fontFamily:'Tahoma, sans-serif' };

// ── RecvRow tahrirlash modali ─────────────────────────────────────────────────
export function RecvEditModal({ row, warehouses, myWh, onSave, onClose, linkedSale, cementTypesList, resolveBrandType, onLearnBrandType }) {
  // Tiket bo'sh bo'lsa "Karta nomi" dan avtomatik to'ldiriladi (tahrirlash mumkin)
  // Turi yozilmagan eski yozuvlarda ham marka bo'yicha tur taklif qilinadi —
  // tahrirlash oynasi shu bo'shliqni to'ldirishning eng qulay joyi.
  const [f, setF]   = useState({
    ...row,
    contractNo: String(row?.contractNo || '').trim() || ticketFromCard(row?.cardName),
    cementType: row?.cementType || (resolveBrandType ? resolveBrandType(row?.brand).type : ''),
  });
  const [sf, setSf] = useState(linkedSale ? { ...linkedSale } : null);
  const sv = v => e => setF(p => ({ ...p, [v]: e.target.value }));
  const ss = v => e => setSf(p => ({ ...p, [v]: e.target.value }));
  const handle = e => {
    e.preventDefault();
    const recvFields = { source: f.source, brand: f.brand, tons: f.tons, pricePerTon: f.pricePerTon, vehicleNo: f.vehicleNo, cardName: f.cardName, factoryTime: f.factoryTime, paymentChannel: f.paymentChannel, warehouseId: f.warehouseId, izoh: f.izoh, cementType: f.cementType, contractNo: f.contractNo || '' };
    const saleFields = sf ? { customer: sf.customer, pricePerTon: sf.pricePerTon, paymentChannel: sf.paymentChannel, note: sf.note } : null;
    if (onLearnBrandType) onLearnBrandType(f.brand, f.cementType);
    onSave(recvFields, saleFields);
  };
  return createPortal(
    <div onClick={onClose} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:9100, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:16, overflowY:'auto' }}>
      <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:8, width:'100%', maxWidth:520, marginTop:20, fontFamily:'Tahoma, sans-serif' }}>
        <div style={{ background:'#0b5cad', color:'#fff', padding:'12px 16px', borderRadius:'8px 8px 0 0', fontWeight:'bold', display:'flex', justifyContent:'space-between' }}>
          <span>✏️ Yozuvni tahrirlash</span>
          <button onClick={onClose} style={{ background:'none', border:'none', color:'#fff', cursor:'pointer', fontSize:18, lineHeight:1 }}>✕</button>
        </div>
        <form onSubmit={handle} style={{ padding:16, display:'flex', flexDirection:'column', gap:10 }}>
          {!f.pending && (
            <div style={{ fontSize:12, color:'#d97706', background:'#fff3e0', padding:8, borderRadius:4 }}>
              ⚠ Tasdiqlangan yozuv — tonnani o'zgartirish yetkazib beruvchi qarziga ta'sir qilmaydi (qo'lda tekshiring)
            </div>
          )}
          {/* ── Kirim (RecvRow) ma'lumotlari ── */}
          <div style={{ fontWeight:'bold', fontSize:12, color:'#0b5cad', borderBottom:'1px solid #e3f2fd', paddingBottom:4 }}>📦 Kirim ma'lumotlari</div>
          <div style={{ display:'flex', gap:10 }}>
            <Field label="Zavod / Manba *">
              <input value={f.source||''} onChange={sv('source')} style={vInp} placeholder="Zavod nomi" required />
            </Field>
            <Field label="Marka">
              <input value={f.brand||''}
                onChange={e => { const brand = e.target.value;
                  setF(p => ({ ...p, brand, cementType: p.typeTouched ? p.cementType : (resolveBrandType ? resolveBrandType(brand).type : p.cementType) })); }}
                style={vInp} placeholder="Sement markasi" />
            </Field>
          </div>
          <div style={{ display:'flex', gap:10 }}>
            <Field label="Sement turi">
              <select value={f.cementType||''} onChange={e => setF(p => ({ ...p, cementType: e.target.value, typeTouched: true }))} style={vInp}>
                <option value="">— tanlang —</option>
                {(cementTypesList || []).map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            {/* Shartnoma (tiket) raqami — Birja bo'limidagi solishtiruv kaliti */}
            <Field label="Shartnoma / Tiket №">
              <input value={f.contractNo||''} onChange={sv('contractNo')} style={vInp} placeholder="masalan A26007338" />
            </Field>
          </div>
          <div style={{ display:'flex', gap:10 }}>
            <Field label="Tonna *">
              <input type="number" value={f.tons||''} onChange={sv('tons')} style={vInp} required />
            </Field>
            <Field label="Narx (1 tn)">
              <MoneyInput value={f.pricePerTon||''} onChange={sv('pricePerTon')} style={vInp} />
            </Field>
          </div>
          <div style={{ display:'flex', gap:10 }}>
            <Field label="Mashina №">
              <input value={f.vehicleNo||''} onChange={sv('vehicleNo')} style={vInp} />
            </Field>
            <Field label="Karta nomi">
              <input value={f.cardName||''} onChange={sv('cardName')} style={vInp} />
            </Field>
          </div>
          <div style={{ display:'flex', gap:10 }}>
            <Field label="Vaqt (zavod)">
              <input value={f.factoryTime||''} onChange={sv('factoryTime')} style={vInp} placeholder="2026-06-24 20:57:13" />
            </Field>
            <Field label="To'lov usuli">
              {/* Zavoddan yuk odatda bank o'tkazmasi bilan olinadi */}
              <select value={f.paymentChannel||'bank'} onChange={sv('paymentChannel')} style={vInp}>
                <option value="bank">🏦 Bank</option>
                <option value="naqd">💵 Naqd</option>
                <option value="click">📱 Click</option>
              </select>
            </Field>
          </div>
          {warehouses?.length > 1 && (
            <Field label="Sklad">
              <select value={f.warehouseId||myWh} onChange={sv('warehouseId')} style={vInp}>
                {warehouses.map(w => <option key={w.id} value={w.id}>🏬 {w.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Izoh">
            <input value={f.izoh||''} onChange={sv('izoh')} style={vInp} placeholder="Ixtiyoriy" />
          </Field>

          {/* ── Sotuv (birdan sotish) ma'lumotlari — faqat bog'liq savdo bo'lsa ── */}
          {sf && (
            <>
              <div style={{ fontWeight:'bold', fontSize:12, color:'#15803d', borderBottom:'1px solid #e8f5e9', paddingBottom:4, marginTop:4 }}>
                🛒 Ulgurji sotuv ma'lumotlari
              </div>
              <div style={{ fontSize:11, color:'#555', background:'#f1f8e9', padding:'6px 10px', borderRadius:4 }}>
                Mijoz: <b>{sf.customer}</b> · {sf.tons} tn × {fmt(sf.pricePerTon)} = <b>{fmt(Number(sf.tons||0)*Number(sf.pricePerTon||0))} so'm</b>
              </div>
              <div style={{ display:'flex', gap:10 }}>
                <Field label="Mijoz *">
                  <input value={sf.customer||''} onChange={ss('customer')} style={vInp} placeholder="Mijoz ismi" required />
                </Field>
                <Field label="Sotish narxi (1 tn)">
                  <MoneyInput value={sf.pricePerTon||''} onChange={ss('pricePerTon')} style={vInp} />
                </Field>
              </div>
              <div style={{ display:'flex', gap:10 }}>
                <Field label="To'lov turi">
                  <select value={sf.paymentChannel||'naqd'} onChange={ss('paymentChannel')} style={vInp}>
                    <option value="naqd">💵 Naqd</option>
                    <option value="bank">🏦 Bank</option>
                    <option value="click">📱 Click</option>
                    <option value="nasiya">⚠️ Nasiya</option>
                    <option value="avans">🅰️ Avansdan</option>
                  </select>
                </Field>
                <Field label="Izoh">
                  <input value={sf.note||''} onChange={ss('note')} style={vInp} placeholder="Ixtiyoriy" />
                </Field>
              </div>
            </>
          )}

          <div style={{ display:'flex', gap:8, justifyContent:'flex-end', marginTop:4 }}>
            <button type="button" onClick={onClose} style={{ padding:'8px 20px', border:'1px solid #ccc', borderRadius:6, cursor:'pointer', background:'#f5f5f5' }}>Bekor</button>
            <button type="submit" style={{ padding:'8px 28px', background:'#0b5cad', color:'#fff', border:'none', borderRadius:6, cursor:'pointer', fontWeight:'bold', fontSize:14 }}>✓ Saqlash</button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

const thS = { border:'1px solid #999', padding:'5px 8px', background:'#f1f5f9', fontWeight:'bold', fontSize:12, textAlign:'left' };
const tdS = { border:'1px solid #ccc', padding:'5px 8px', fontSize:12 };
// "⋮" — neytral ko'rinish: bu tugma o'zi hech narsa o'chirmaydi, faqat menyu
// ochadi. Qizil rang bermaymiz, aks holda yana "xavfli" tuyulardi.
const moreBtn = { padding:'2px 7px', cursor:'pointer', background:'#f5f5f5', border:'1px solid #bbb', borderRadius:3, color:'#555', fontSize:14, lineHeight:1, fontWeight:'bold' };
