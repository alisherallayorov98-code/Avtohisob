// Kun bo'yicha hisob (sof): istalgan kun oxiridagi pul va shu kuni qilingan hamma ish.
// Pul harakati channelFlow'dan olinadi, shuning uchun bugungi natija kassa/bank/Click qoldig'iga teng.
import { channelFlow } from './channelFlow.js';
import { parseRu } from './dateRange.js';
import { isTransferRow } from './transferRow.js';

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };

export const CHANNELS = [['naqd', 'Naqd'], ['bank', 'Bank'], ['click', 'Click']];

export function flowsOf(d) {
  const one = (channel, rows, incomeRows, expenseRows) => channelFlow({ rows, incomeRows, expenseRows, soldRows: d.soldRows || [], salesRows: d.salesRows, channel });
  return {
    naqd: one('naqd', d.cashRows, d.incomeRows, d.expenseRows),
    bank: one('bank', d.bankRows, d.bankIncomeRows, d.bankExpenseRows),
    click: one('click', d.clickRows, d.clickIncomeRows, d.clickExpenseRows),
  };
}

/** `date` (kk.oo.yyyy) kuni oxiridagi pul. Sanasi o'qilmagan yozuv ham qo'shiladi: jami qoldiqdan farq qilmasin. */
export function balanceOn(d, date, flows = flowsOf(d)) {
  const end = parseRu(date);
  const upTo = (list) => list.reduce((s, r) => { const t = parseRu(r.date); return Number.isNaN(t) || t <= end ? s + r.amount : s; }, 0);
  const naqd = num(d.cashOpening?.amount) + upTo(flows.naqd);
  const bank = num(d.bankOpening?.amount) + upTo(flows.bank);
  const click = num(d.clickOpening?.amount) + upTo(flows.click);
  return { naqd, bank, click, jami: naqd + bank + click };
}

/** Shu kungi pul: keldi/ketdi. Kassadan bankka ko'chirish kirim ham, chiqim ham emas, lekin ro'yxatda turadi. */
export function moneyOn(date, flows) {
  const list = CHANNELS.flatMap(([k, l]) => flows[k].filter(r => r.date === date).map(r => ({ ...r, key: `${k}-${r.key}`, kind: k, channel: l, move: isTransferRow(r.row) })));
  const real = list.filter(r => !r.move);
  return {
    list,
    keldi: real.reduce((s, r) => s + Math.max(0, r.amount), 0),
    ketdi: real.reduce((s, r) => s + Math.max(0, -r.amount), 0),
  };
}

const PAY = { naqd: 'Naqd', bank: 'Bank', click: 'Click', nasiya: 'Qarzga', avans: 'Avansdan' };
// Sotuvdan tushgan pul sotuv qatorida turibdi — ikkinchi marta chiqmaydi
const FROM_SALE = ['sale', 'sold', 'sklad_sale', 'recv'];

/** Dasturga yozilgan hamma ish: sotuv, zavod yuki, pul. Yangisi tepada. */
export function workLog(d, flows = flowsOf(d)) {
  const at = (r) => { const t = num(r.createdAt || r.id); return t > 1e11 ? t : 0; };
  const sale = (p, r) => ({ key: `${p}-${r.id}`, kind: 'sale', what: 'Sotdi', who: r.customer || '', tons: num(r.tons), sum: num(r.tons) * num(r.pricePerTon), pay: PAY[r.paymentChannel] || r.paymentChannel || '', date: r.date, at: at(r), worker: r.worker || '' });
  return [
    ...(d.salesRows || []).map(r => sale('sale', r)),
    ...(d.soldRows || []).map(r => sale('sold', r)),
    ...(d.skladRows || []).filter(r => r.type === 'chiqim').map(r => ({ key: `kg-${r.id}`, kind: 'sale', what: 'Kilolab sotdi', who: r.customer || '', tons: Math.abs(num(r.kg)) / 1000, sum: num(r.amount), pay: PAY[r.channel] || '', date: r.date, at: at(r), worker: r.worker || '' })),
    ...(d.recvRows || []).map(r => ({ key: `recv-${r.id}`, kind: 'recv', what: r.pending ? 'Zavod yuki (tasdiqlanmagan)' : 'Zavod yuki', who: r.source || '', tons: num(r.tons), sum: num(r.tons) * num(r.pricePerTon), pay: '', date: r.date, at: at(r), worker: r.worker || '' })),
    ...CHANNELS.flatMap(([k, l]) => flows[k]
      .filter(r => r.from !== 'sold' && !(r.row.auto && FROM_SALE.includes(r.row.sourceType)) && !isTransferRow(r.row))
      .map(r => ({ key: `${k}-${r.key}`, kind: r.amount >= 0 ? 'in' : 'out', what: r.what, who: r.who || r.note, tons: 0, sum: Math.abs(r.amount), pay: l, date: r.date, at: at(r.row), worker: r.worker }))),
  ].sort((a, b) => (b.at || parseRu(b.date) || 0) - (a.at || parseRu(a.date) || 0));
}
