// Zanjir testlari uchun: `measure` — hamma qoldiqlar bitta ro'yxatda, `problems` — sahifalar bir-biriga to'g'ri keladimi.
import { auditState } from '../auditState.js';
import { buildParts, gapOf } from '../balanceParts.js';
import { buildReport } from '../reportData.js';
import { channelFlow, flowIn, flowOut } from '../channelFlow.js';
import { customerSummary, customerSummaryAll } from '../customerSummary.js';
import { debtorsOf, homeData } from '../homeData.js';
import { driverBalance } from '../driverBalance.js';
import { groupDebts } from '../debtGrouping.js';
import { moneyFlow } from '../moneyFlow.js';
import { sameName } from '../customerRef.js';

const n = (v) => Number(v || 0);
const r3 = (v) => { const x = Math.round(n(v) * 1000) / 1000; return x === 0 ? 0 : x; };
const sum = (a, f) => a.reduce((s, x) => s + n(f(x)), 0);

/** Hamma qoldiq: { naqd, bank, click, sement, ... }. Nollar tushib qoladi, shuning uchun farqni solishtirish oson. */
export function measure(d) {
  const m = {
    naqd: d.totalCashBalance, bank: d.totalBankBalance, click: d.totalClickBalance,
    sement: d.totalCementBalance, kilo: d.totalSkladKg, qarz: d.totalDebts, avans: d.totalAdvances, zavodQarzi: d.totalSupplierDebt,
  };
  d.cementByWarehouse.forEach(w => { m[`ombor ${w.name}`] = w.balance; });
  Object.entries(d.cementBalanceByType).forEach(([t, v]) => { m[`tur ${t}`] = v; });
  Object.entries(d.skladKgByType).forEach(([t, v]) => { m[`kilo ${t}`] = v; });
  d.customers.forEach(c => { const s = customerSummary(c, d); m[`${c.name} qarzi`] = s.qolganQarz; m[`${c.name} avansi`] = s.qolganAvans; m[`${c.name} oldi`] = s.totalTon; });
  d.supplierList.forEach(s => { m[`${s} ga qarz`] = d.supplierDebtOf(s); });
  d.drivers.forEach(x => { m[`${x.name} haydovchi`] = driverBalance(x, d).balance; });
  d.workers.forEach(w => { m[`${w.name} oyligi`] = w.paid; });
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, r3(v)]).filter(([, v]) => v !== 0));
}

/** Ikki o'lchov farqi: { nima: qanchaga o'zgardi } */
export function diff(a, b) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = r3(n(b[k]) - n(a[k])); if (x) out[k] = x; }
  return out;
}

const ROWS = ['cashRows', 'bankRows', 'clickRows', 'incomeRows', 'expenseRows', 'bankIncomeRows', 'bankExpenseRows', 'clickIncomeRows', 'clickExpenseRows',
  'salesRows', 'soldRows', 'recvRows', 'skladRows', 'debtRows', 'advanceRows', 'supplierPayments', 'salaryPayments', 'workers', 'drivers', 'driverTrips', 'customers', 'suppliers', 'countRows', 'bankPendingRows'];
export const rowsOf = (d) => Object.fromEntries(ROWS.map(k => [k, d[k]]));

/** Bir yozuv ko'rinadigan hamma joy bir xil raqam aytadimi. Bo'sh ro'yxat — hammasi joyida. */
export function problems(d, now) {
  const bad = auditState(d).filter(f => f.level === 'xato').map(f => `${f.title}: ${[].concat(f.detail).join('; ')}`);
  const eq = (what, a, b, eps = 0.01) => { if (!(Math.abs(n(a) - n(b)) <= eps)) bad.push(`${what}: ${n(a)} va ${n(b)}`); };

  for (const t of ['naqd', 'bank', 'click', 'cement']) { const p = buildParts(t, d); if (gapOf(p)) bad.push(`Qoldiqlar sahifasi (${t}) qismlari jamiga teng emas: ${JSON.stringify(gapOf(p))}`); }
  eq('Omborlar yig\'indisi', sum(d.cementByWarehouse, w => w.balance), d.totalCementBalance);
  const types = d.cementTypes, noType = (r) => !types.includes(r.cementType), kgOf = {};
  d.skladRows.filter(r => r.type === 'kirim').forEach(r => { kgOf[r.sourceId] = (kgOf[r.sourceId] || 0) + n(r.kg); });
  const bare = sum(d.recvRows.filter(r => !r.pending && noType(r)), r => n(r.tons) - (kgOf[r.id] || 0) / 1000) - sum([...d.salesRows, ...d.soldRows].filter(noType), r => r.tons);
  eq('Turlar yig\'indisi', sum(Object.values(d.cementBalanceByType), v => v) + bare + n(d.cementOpening.tons) + n(d.cementFixTons), d.totalCementBalance);

  // Mijozlar: kartochka, ro'yxat, Qarzlar sahifasi va bosh sahifa bir xil qarz aytadi
  const all = customerSummaryAll(d), by = { qarz: 0, avans: 0 };
  d.customers.forEach(c => {
    const one = customerSummary(c, d), row = all.get(c.id);
    by.qarz += one.qolganQarz; by.avans += one.qolganAvans;
    eq(`${c.name} qarzi`, one.qolganQarz, row.qolganQarz); eq(`${c.name} avansi`, one.qolganAvans, row.qolganAvans); eq(`${c.name} xaridi`, one.totalXarid, row.totalXarid);
  });
  if ([...d.debtRows, ...d.advanceRows].every(r => d.customers.some(c => c.id === r.customerId || sameName(c.name, r.customer)))) {
    eq('Mijozlar qarzi', by.qarz, d.totalDebts); eq('Mijozlar avansi', by.avans, d.totalAdvances);
  }
  eq('Qarzlar sahifasi', sum(groupDebts(d.debtRows), g => g.remaining), d.totalDebts);
  eq('Bosh sahifa qarzdorlar', sum(debtorsOf(d.debtRows, now), x => x.sum), d.totalDebts);

  // Pul: hisobot, kanal sahifalari va qoldiq
  const total = d.totalCashBalance + d.totalBankBalance + d.totalClickBalance, open = n(d.cashOpening.amount) + n(d.bankOpening.amount) + n(d.clickOpening.amount);
  eq('Hisobot (hamma vaqt)', buildReport(d, -8e15, 8e15).periodNetCash + open, total);
  const f = moneyFlow(d); eq('Kirim-chiqim', f.totalIncome - f.totalExpense + open, total);
  eq('Bosh sahifa puli', homeData(d, now).money, total);
  for (const [ch, rows, inc, exp, op, bal] of [
    ['naqd', d.cashRows, d.incomeRows, d.expenseRows, d.cashOpening, d.totalCashBalance],
    ['bank', d.bankRows, d.bankIncomeRows, d.bankExpenseRows, d.bankOpening, d.totalBankBalance],
    ['click', d.clickRows, d.clickIncomeRows, d.clickExpenseRows, d.clickOpening, d.totalClickBalance]]) {
    const l = channelFlow({ rows, incomeRows: inc, expenseRows: exp, soldRows: d.soldRows, salesRows: d.salesRows, channel: ch });
    eq(`${ch} sahifasi`, flowIn(l) - flowOut(l) + n(op.amount), bal);
  }

  // Har sotuvning puli yo'lini topganmi, sanasi va mijozi bir xilmi
  const money = [['naqd', d.cashRows], ['bank', d.bankRows], ['click', d.clickRows]];
  const sale = (s, type, total, ch) => {
    const debts = d.debtRows.filter(r => r.auto && r.sourceType === type && r.sourceId === s.id);
    const cash = money.flatMap(([k, rows]) => rows.filter(r => r.auto && r.sourceType === type && r.sourceId === s.id).map(r => ({ ...r, k })));
    const onDebt = ch === 'nasiya' || ch === 'avans';
    eq(`${s.customer} sotuvining puli`, onDebt ? sum(debts, r => r.amount) + n(s.advanceUsed) : sum(cash.filter(r => r.k === ch), r => r.amount), total);
    if (onDebt ? cash.length : debts.length) bad.push(`${s.customer} sotuvi ham qarzda, ham kassada`);
    for (const r of [...debts, ...cash]) if (r.date !== s.date) bad.push(`${s.customer}: sotuv sanasi ${s.date}, puli ${r.date}`);
    for (const r of debts) if (r.customerId !== s.customerId || r.customer !== s.customer) bad.push(`Sotuv ${s.customer}ga, qarzi ${r.customer}da`);
    if (type === 'sale') for (const r of [...debts, ...cash]) {
      if ((r.contractNo || '') !== (s.contractNo || '')) bad.push(`${s.customer}: sotuv tiketi ${s.contractNo}, puliniki ${r.contractNo}`);
      if (s.vehicleNo && !(r.desc || r.note).includes(s.vehicleNo)) bad.push(`${s.customer}: puli izohida mashina raqami eski`);
    }
    for (const a of d.advanceRows) for (const u of a.usages || []) if (u.saleId === s.id && a.customerId !== s.customerId) bad.push(`${s.customer} sotuvi ${a.customer} avansidan yechilgan`);
  };
  d.salesRows.forEach(s => {
    sale(s, 'sale', n(s.tons) * n(s.pricePerTon), s.paymentChannel || 'naqd');
    const load = s.recvId != null && d.recvRows.find(r => r.id === s.recvId);
    if (load && d.whOf(load) !== d.whOf(s)) bad.push(`${s.customer}: yuk bir omborda, sotuvi boshqasida`);
    if (load && load.cementType && load.cementType !== s.cementType) bad.push(`${s.customer}: yuk turi ${load.cementType}, sotuvi ${s.cementType}`);
  });
  d.skladRows.filter(r => r.type === 'chiqim').forEach(s => sale(s, 'sklad_sale', Math.abs(n(s.kg)) * n(s.pricePerKg), s.channel || 'naqd'));

  // Qarzga to'langan pul kassaga tushganmi
  for (const [ch, rows] of money) {
    eq(`Qarz to'lovlari (${ch})`, sum(d.debtRows.flatMap(r => r.payments || []).filter(p => p.channel === ch), p => p.amount), sum(rows.filter(r => r.auto && r.sourceType === 'debt_payment'), r => r.amount));
  }
  const ids = new Map();
  for (const k of ROWS) for (const r of d[k]) { if (!Number.isFinite(n(r.amount)) || !Number.isFinite(n(r.tons))) bad.push(`${k}: son emas`); if (ids.has(`${k}:${r.id}`)) bad.push(`${k}: takror id`); ids.set(`${k}:${r.id}`, 1); }
  return bad;
}
