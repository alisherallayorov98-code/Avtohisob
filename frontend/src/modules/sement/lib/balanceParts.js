// Qoldiq qayerdan yig'ilgani: har qism alohida (summasi, nechta yozuv, qayerda ko'riladi). React yo'q, testlanadi.
// Qismlar yig'indisi `total` bilan solishtiriladi (`gap`): farq hisobda xato borligini bildiradi va yashirilmaydi.
import { custKey } from './customerRef.js';

const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };

// Har bir balans turi uchun tarkibni hisoblaymiz.
// DataContext dagi formulalar bilan AYNAN bir xil bo'lishi shart.
export function buildParts(type, d) {
  const sum = (arr, f) => (arr || []).reduce((s, r) => s + f(r), 0);
  const amt = (r) => Number(r.amount || 0);

  if (type === 'naqd') {
    // totalCashBalance = cashOpening + cashRows + income − expense + soldNaqd
    const soldNaqd = (d.soldRows || []).filter(r => (r.paymentChannel || 'naqd') === 'naqd');
    return {
      total: d.totalCashBalance,
      unit: "so'm",
      parts: [
        { label: "Boshida bor edi", value: Number(d.cashOpening?.amount || 0),
          note: d.cashOpening?.date ? `${d.cashOpening.date} kuni qo'lda yozilgan` : "sanasi yozilmagan",
          opening: 'cash' },
        // Bu yozuvlarning HAMMASI naqd qoldiq sahifasida (gen_info?tab=cash)
        // "Butun tarix" rejimida ko'rinadi. Kassir bo'limi faqat bugungisini
        // ko'rsatgani uchun eski pulni u yerdan topib bo'lmasdi.
        { label: 'Kassa yozuvlari', value: sum(d.cashRows, amt), count: (d.cashRows || []).length,
          note: "savdo, qarz to'lovi, avans, oylik va xarajatlar", to: '/gen_info?tab=cash&all=1' },
        { label: 'Boshqa kirim', value: sum(d.incomeRows, amt), count: (d.incomeRows || []).length, to: '/gen_info?tab=cash&all=1' },
        { label: 'Boshqa chiqim', value: -sum(d.expenseRows, amt), count: (d.expenseRows || []).length, to: '/gen_info?tab=cash&all=1' },
        { label: 'Eski savdo', value: sum(soldNaqd, r => Number(r.tons || 0) * Number(r.pricePerTon || 0)),
          count: soldNaqd.length, to: '/sold_tons' },
      ],
    };
  }

  if (type === 'bank') {
    const soldBank = (d.soldRows || []).filter(r => r.paymentChannel === 'bank');
    return {
      total: d.totalBankBalance,
      unit: "so'm",
      parts: [
        { label: "Boshida bor edi", value: Number(d.bankOpening?.amount || 0),
          note: d.bankOpening?.date ? `${d.bankOpening.date} kuni qo'lda yozilgan` : "sanasi yozilmagan",
          opening: 'bank' },
        { label: 'Bank yozuvlari', value: sum(d.bankRows, amt), count: (d.bankRows || []).length,
          note: "savdo, qarz to'lovi, avans va boshqalar", to: '/gen_info?tab=bank&all=1' },
        { label: 'Bankka kelgan', value: sum(d.bankIncomeRows, amt), count: (d.bankIncomeRows || []).length, to: '/gen_info?tab=bank&all=1' },
        { label: 'Bankdan ketgan', value: -sum(d.bankExpenseRows, amt), count: (d.bankExpenseRows || []).length, to: '/gen_info?tab=bank&all=1' },
        { label: 'Eski savdo', value: sum(soldBank, r => Number(r.tons || 0) * Number(r.pricePerTon || 0)),
          count: soldBank.length, to: '/sold_tons' },
      ],
    };
  }

  if (type === 'click') {
    const soldClick = (d.soldRows || []).filter(r => r.paymentChannel === 'click');
    return {
      total: d.totalClickBalance,
      unit: "so'm",
      parts: [
        { label: "Boshida bor edi", value: Number(d.clickOpening?.amount || 0),
          note: d.clickOpening?.date ? `${d.clickOpening.date} kuni qo'lda yozilgan` : "sanasi yozilmagan",
          opening: 'click' },
        { label: 'Click yozuvlari', value: sum(d.clickRows, amt), count: (d.clickRows || []).length, to: '/gen_info?tab=click&all=1' },
        { label: 'Clickka kelgan', value: sum(d.clickIncomeRows, amt), count: (d.clickIncomeRows || []).length, to: '/gen_info?tab=click&all=1' },
        { label: 'Clickdan ketgan', value: -sum(d.clickExpenseRows, amt), count: (d.clickExpenseRows || []).length, to: '/gen_info?tab=click&all=1' },
        { label: 'Eski savdo', value: sum(soldClick, r => Number(r.tons || 0) * Number(r.pricePerTon || 0)),
          count: soldClick.length, to: '/sold_tons' },
      ],
    };
  }

  if (type === 'cement') {
    // totalCementBalance = cementOpening + ulgurji qabul − eski savdo − yangi sotuv
    // Skladga (kg) o'tkazilgan qism qabuldan chiqarib tashlanadi.
    const skladKgByRecv = {};
    (d.skladRows || []).filter(r => r.type === 'kirim' && r.sourceId)
      .forEach(r => { skladKgByRecv[r.sourceId] = (skladKgByRecv[r.sourceId] || 0) + Number(r.kg || 0); });
    // TASDIQLANMAGAN (pending) yuk qoldiqqa kirmaydi — DataContext'dagi
    // formula bilan aynan bir xil bo'lishi shart, aks holda pastdagi
    // o'z-o'zini tekshirish farq ko'rsatib qizarardi.
    const recvOk = (d.recvRows || []).filter(r => !r.pending);
    const recvNet = recvOk.reduce((s, r) =>
      s + Math.max(0, Number(r.tons || 0) - (skladKgByRecv[r.id] || 0) / 1000), 0);
    const toSkladTons = Object.values(skladKgByRecv).reduce((s, kg) => s + kg, 0) / 1000;
    const pendTons = (d.recvRows || []).filter(r => r.pending).reduce((s, r) => s + Number(r.tons || 0), 0);

    return {
      // Bosh sahifadagi raqam bilan bir xil: tonnalab ombor + chakana sklad (kg)
      total: Number(d.totalCementBalance || 0) + Number(d.totalSkladKg || 0) / 1000,
      unit: 'tonna',
      isTons: true,
      parts: [
        { label: "Boshida bor edi", value: Number(d.cementOpening?.tons || 0),
          note: d.cementOpening?.date ? `${d.cementOpening.date} kuni qo'lda yozilgan` : "sanasi yozilmagan",
          opening: 'cement' },
        { label: 'Zavoddan kelgan', value: recvNet, count: recvOk.length,
          note: [
            toSkladTons > 0 ? `yana ${fmtT(toSkladTons)} tonna kilolab sotishga o'tkazilgan` : '',
            pendTons > 0 ? `${fmtT(pendTons)} tonna hali tekshirilmagan, hisobga kirmagan` : '',
          ].filter(Boolean).join(', '),
          to: '/recv_tons' },
        { label: 'Tonnalab sotilgan', value: -(d.salesRows || []).reduce((s, r) => s + Number(r.tons || 0), 0),
          count: (d.salesRows || []).length, to: '/recv_tons' },
        { label: 'Eski savdo', value: -(d.soldRows || []).reduce((s, r) => s + Number(r.tons || 0), 0),
          count: (d.soldRows || []).length, to: '/sold_tons' },
        ...(Number(d.cementFixTons || 0) !== 0 ? [{ label: "Sanab to'g'rilangan", value: Number(d.cementFixTons), to: '/sanash' }] : []),
        ...(Number(d.totalSkladKg || 0) !== 0 ? [{ label: 'Kilolab sotiladigan qismi', value: Number(d.totalSkladKg) / 1000, to: '/kassir?tab=sotuv' }] : []),
      ],
    };
  }

  if (type === 'debt') {
    // customerId bo'yicha guruhlash — xom nom ishlatilsa bitta mijoz
    // ("Ali aka" / "ali  aka") ro'yxatda ikki qator bo'lib chiqardi.
    const byCust = new Map();
    (d.debtRows || []).forEach(r => {
      const q = Math.max(0, Number(r.amount || 0) - Number(r.paid || 0));
      if (q <= 0) return;
      const key = r.customerId != null ? `#${r.customerId}` : custKey(r.customer);
      if (!key) return;
      const prev = byCust.get(key);
      if (prev) prev[1] += q; else byCust.set(key, [r.customer, q]);
    });
    const list = [...byCust.values()].sort((a, b) => b[1] - a[1]);
    return {
      total: d.totalDebts,
      unit: "so'm",
      customList: list,
      parts: [
        { label: 'Qarzi bor mijozlar', value: d.totalDebts, count: list.length, to: '/debts' },
      ],
    };
  }

  return null;
}

export function gapOf({ total, parts, isTons }) {
  const sum = parts.reduce((s, p) => s + Number(p.value || 0), 0), diff = Number(total || 0) - sum;
  return Math.abs(diff) > (isTons ? 0.001 : 0.5) ? { sum, diff } : null;
}
