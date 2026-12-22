// Bosh sahifa raqamlari — sof hisob (React yo'q, testlanadi).
// Pul/sotuv qoidalari boshqa joydagi bilan BIR XIL manbadan: allSalesOf, moneyFlowOnDay.
import { allSalesOf, saleSumOf, rowTs, parseDate } from './reportData.js';
import { moneyFlowOnDay } from './moneyFlow.js';
import { custKey } from './customerRef.js';

const DAY = 864e5;
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const dayStart = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const ru = (ts) => new Date(ts).toLocaleDateString('ru-RU');

// Qarzdorlar: mijoz bo'yicha yig'indi va eng eski to'lanmagan qarz necha kunlik
export function debtorsOf(debtRows, now = Date.now()) {
  const m = new Map();
  (debtRows || []).forEach(r => {
    const left = Math.max(0, num(r.amount) - num(r.paid));
    if (left <= 0) return;
    const key = r.customerId != null ? `#${r.customerId}` : custKey(r.customer);
    if (!key) return;
    const ts = parseDate(r.date) || num(r.createdAt || r.id);
    const p = m.get(key) || { key, name: r.customer, sum: 0, oldest: ts };
    p.sum += left;
    p.oldest = Math.min(p.oldest, ts);
    m.set(key, p);
  });
  const today = dayStart(now);
  return [...m.values()]
    .map(d => ({ ...d, days: Math.max(0, Math.round((today - dayStart(d.oldest)) / DAY)) }))
    .sort((a, b) => b.sum - a.sum);
}

// Ombordagi sement (tonnalab + chakana kg) va shu tezlikda necha kunga yetishi (oxirgi 30 kun sotuvi)
export function stockOf(data, now = Date.now()) {
  const tons = num(data.totalCementBalance) + num(data.totalSkladKg) / 1000;
  const from = dayStart(now) - 29 * DAY;
  const sold = allSalesOf(data).filter(r => { const t = rowTs(r); return t >= from && t <= now; });
  const total = sold.reduce((s, r) => s + num(r.tons), 0);
  const first = sold.reduce((mn, r) => Math.min(mn, dayStart(rowTs(r))), dayStart(now));
  const days = Math.round((dayStart(now) - first) / DAY) + 1;
  // 7 kundan kam tarixda o'rtacha ishonchsiz — taxmin aytilmaydi
  const perDay = days >= 7 ? total / days : 0;
  return { tons, perDay, daysLeft: perDay > 0 && tons > 0 ? Math.floor(tons / perDay) : null };
}

// Kunlar bo'yicha sotuv (bugun — oxirgisi)
export function salesByDay(data, n, now = Date.now()) {
  const d = new Date(now);
  const out = Array.from({ length: n }, (_, i) => {
    const ts = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (n - 1 - i)).getTime();
    return { ts, date: ru(ts), sum: 0, tons: 0, count: 0 };
  });
  const idx = new Map(out.map(x => [x.ts, x]));
  allSalesOf(data).forEach(r => {
    const x = idx.get(dayStart(rowTs(r)));
    if (!x) return;
    x.sum += saleSumOf(r); x.tons += num(r.tons); x.count += 1;
  });
  return out;
}

export function homeData(data, now = Date.now()) {
  const days = salesByDay(data, 14, now);
  const flow = moneyFlowOnDay(data, ru(now));
  const debtors = debtorsOf(data.debtRows, now);
  return {
    days, today: days[days.length - 1],
    moneyIn: flow.totalIncome, moneyOut: flow.totalExpense,
    money: num(data.totalCashBalance) + num(data.totalBankBalance) + num(data.totalClickBalance),
    stock: stockOf(data, now),
    debtors, oldDebtors: debtors.filter(x => x.days >= 30),
  };
}

// O'z pulimiz = bizda bor narsa − birovga beradigan pulimiz.
// Sement oxirgi olingan narxda baholanadi (narx yo'q bo'lsa — 0).
export function netWorth(data, { workerDebt = 0, driverDebt = 0 } = {}) {
  const priced = (data.recvRows || []).filter(r => !r.pending && num(r.pricePerTon) > 0);
  const last = priced.reduce((b, r) => (!b || rowTs(r) >= rowTs(b) ? r : b), null);
  const price = last ? num(last.pricePerTon) : 0;
  const tons = Math.max(0, stockOf(data).tons);
  const has = { money: num(data.totalCashBalance) + num(data.totalBankBalance) + num(data.totalClickBalance), debts: num(data.totalDebts), cement: tons * price };
  const owe = { factory: num(data.totalSupplierDebt), advances: num(data.totalAdvances), workers: num(workerDebt), drivers: num(driverDebt) };
  const hasSum = has.money + has.debts + has.cement;
  const oweSum = owe.factory + owe.advances + owe.workers + owe.drivers;
  return { has, owe, hasSum, oweSum, net: hasSum - oweSum, tons, price };
}
