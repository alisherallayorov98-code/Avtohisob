// Robot tahlilchi — umumiy yordamchilar (sof, tashqi AI yo'q).
import { allSalesOf, saleSumOf, rowTs } from '../reportData.js';
import { nameKey } from '../customerRef.js';

export const DAY = 864e5;
export const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
export const money = (n) => Math.round(num(n)).toLocaleString('ru-RU').replace(/,/g, ' ');
export const tn = (n) => (Math.round(num(n) * 100) / 100).toLocaleString('ru-RU');
export const dayStart = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const daysAgo = (ts, now) => Math.round((dayStart(now) - dayStart(ts)) / DAY);
export const custId = (r) => (r.customerId != null ? `#${r.customerId}` : nameKey(r.customer));
export { allSalesOf, saleSumOf, rowTs };

// 1 tonna sement bizga qanchaga tushgani:
//   sotuv zavod yukiga bog'langan bo'lsa — o'sha yuk narxi (aniq),
//   aks holda sotuv kunigacha kelgan oxirgi yuk narxi (avval shu tur bo'yicha) — taxmin.
export function costFinder(data) {
  const priced = (data.recvRows || []).filter(r => !r.pending && num(r.pricePerTon) > 0)
    .map(r => ({ id: r.id, ts: dayStart(rowTs(r)), price: num(r.pricePerTon), type: r.cementType || '' }))
    .sort((a, b) => a.ts - b.ts);
  const byId = new Map(priced.map(r => [r.id, r]));
  const lastOf = (ts, type) => {
    let hit = null;
    for (const r of priced) { if (r.ts > ts) break; if (!type || r.type === type) hit = r; }
    return hit;
  };
  return (sale) => {
    const own = sale.recvId != null && byId.get(sale.recvId);
    if (own) return { price: own.price, exact: true };
    const ts = dayStart(rowTs(sale));
    const hit = (sale.cementType && lastOf(ts, sale.cementType)) || lastOf(ts, '');
    return hit ? { price: hit.price, exact: false } : null;
  };
}

// Sotuvdan foyda: tushum − sementning kelish narxi. Kelish narxi noma'lum sotuv alohida sanaladi.
export function profitOf(data, from, to) {
  const cost = costFinder(data);
  let sum = 0, costSum = 0, tons = 0, unknown = 0;
  allSalesOf(data).forEach(r => {
    const t = rowTs(r);
    if (t < from || t > to) return;
    const c = cost(r);
    if (!c) { unknown += 1; return; }
    sum += saleSumOf(r); costSum += c.price * num(r.tons); tons += num(r.tons);
  });
  return { sum, costSum, profit: sum - costSum, tons, unknown };
}
