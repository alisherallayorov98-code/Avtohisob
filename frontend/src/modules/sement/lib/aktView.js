// Akt sverka uchun ma'lumot: hamma ro'yxat ESKI sanadan YANGI sanaga (ekran, qog'oz va Excel bir xil).
// Ilgari xaridlar sanani harf sifatida solishtirib tartiblanardi: 02.12 yuk 15.11 dan oldin chiqardi.
import { sortByDateDesc } from './dateRange.js';

const num = (v) => Number(v || 0);
export const oldFirst = (rows) => sortByDateDesc(rows || []).reverse();
export const leftOf = (r, used = 'paid') => Math.max(0, num(r.amount) - num(r[used]));

export function aktView(s) {
  const sales = oldFirst(s.sales), debts = oldFirst(s.debts), advs = oldFirst(s.advs);
  const payments = oldFirst(debts.flatMap(d => d.payments || []));
  const sum = (l, f) => l.reduce((a, r) => a + f(r), 0);
  return {
    sales, debts, advs, payments,
    tons: sum(sales, r => num(r.tons)),
    saleSum: sum(sales, r => num(r.tons) * num(r.pricePerTon)),
    debtSum: sum(debts, r => num(r.amount)),
    debtPaid: sum(debts, r => num(r.paid)),
    debtLeft: sum(debts, r => leftOf(r)),
    advSum: sum(advs, r => num(r.amount)),
    advUsed: sum(advs, r => num(r.used)),
    advLeft: sum(advs, r => leftOf(r, 'used')),
    paySum: sum(payments, r => num(r.amount)),
    // To'lanmagan eng eski qarz sanasi: "bu qachondan beri?" degan savolga javob
    since: debts.find(r => leftOf(r) > 0)?.date || '',
  };
}
