// Robotga tayyor savollar. Har javob: { say: 'bir gap', rows: [[nom, qiymat, izoh?]], note?, to?, btn? }
import { debtorsOf, stockOf } from '../homeData.js';
import { buildReport } from '../reportData.js';
import { isTransferRow } from '../transferRow.js';
import { DAY, num, money, tn, dayStart, profitOf, rowTs, custId, allSalesOf, saleSumOf } from './base.js';

const span = (now) => {
  const d = new Date(now), m0 = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return { month: [m0, now], week: [dayStart(now) - 6 * DAY, now], prevWeek: [dayStart(now) - 13 * DAY, dayStart(now) - 6 * DAY - 1] };
};

const outflows = (data, [a, b]) => {
  const m = new Map();
  const add = (k, v) => m.set(k, (m.get(k) || 0) + v);
  const NAMES = { salary: 'Ishchilar oyligi', supplier_payment: "Zavodga to'lov", driver: 'Haydovchilarga' };
  [...(data.cashRows || []), ...(data.bankRows || []), ...(data.clickRows || [])].forEach(r => {
    const t = rowTs(r);
    if (num(r.amount) >= 0 || isTransferRow(r) || t < a || t > b) return;
    add(r.auto ? (NAMES[r.sourceType] || 'Boshqa') : String(r.expenseType || r.customer || '').trim() || "Turi yozilmagan", -num(r.amount));
  });
  [data.expenseRows, data.bankExpenseRows, data.clickExpenseRows].forEach(l => (l || []).forEach(r => { const t = rowTs(r); if (t >= a && t <= b) add(String(r.expenseType || '').trim() || 'Turi yozilmagan', num(r.amount)); }));
  return [...m.entries()].sort((x, y) => y[1] - x[1]);
};

export const QUESTIONS = [
  { key: 'profit', q: 'Shu oy qancha foyda qildim?', a: (d, now) => {
    const p = profitOf(d, ...span(now).month);
    if (!p.tons) return { say: p.unknown ? "Hisoblab bo'lmadi: kelgan yuklarning narxi yozilmagan." : "Shu oy hali sotuv yo'q.", rows: [], to: '/recv_tons', btn: 'Olingan tonna' };
    const costs = outflows(d, span(now).month).filter(([k]) => k !== "Zavodga to'lov");
    const exp = costs.reduce((s, [, v]) => s + v, 0);
    const net = p.profit - exp;
    return { say: net >= 0 ? `Taxminan ${money(net)} so'm foyda.` : `Taxminan ${money(-net)} so'm zarar.`, rows: [['Sotdik', money(p.sum)], ['Shu sement bizga tushgani', `−${money(p.costSum)}`], ['Boshqa xarajatlar (oylik, haydovchi, ijara va hokazo)', `−${money(exp)}`]],
      note: `Qarzga sotilgani ham kirgan.${p.unknown ? ` ${p.unknown} ta sotuv kirmadi, chunki kelish narxi noma'lum.` : ''}`, to: '/reports', btn: 'Hisobotlar' };
  } },
  { key: 'call', q: "Bugun kimga qo'ng'iroq qilay?", a: (d, now) => {
    // Avval eski va katta qarz: summa × kun
    const l = debtorsOf(d.debtRows, now).filter(x => x.days >= 7).sort((a, b) => b.sum * b.days - a.sum * a.days).slice(0, 5);
    return { say: l.length ? `Birinchi ${l[0].name}ga: ${l[0].days} kundan beri ${money(l[0].sum)} so'm qarz.` : "Bir haftadan oshgan qarz yo'q.", rows: l.map(x => [x.name, money(x.sum), `${x.days} kun`]), cards: true, to: '/debts', btn: 'Qarzlar' };
  } },
  { key: 'order', q: 'Qachon va qancha sement olay?', a: (d, now) => {
    const s = stockOf(d, now);
    if (s.daysLeft === null) return { say: s.tons <= 0 ? "Omborda sement yo'q, hozir olish kerak." : `Omborda ${tn(s.tons)} tonna bor. Necha kunga yetishini aytish uchun kamida bir haftalik sotuv kerak.`, rows: [] };
    // Buyurtma kuni omborda ko'pi bilan 3 kunlik qoladi; olingani bilan 2 haftaga yetsin
    const need = Math.max(0, Math.ceil(s.perDay * (14 - Math.min(3, s.daysLeft))));
    const when = new Date(dayStart(now) + Math.max(0, s.daysLeft - 3) * DAY).toLocaleDateString('ru-RU');
    return { say: s.daysLeft <= 3 ? `Hozir oling: ${s.daysLeft} kunga yetadi.` : `${when} gacha buyurtma bering, sement ${s.daysLeft} kunga yetadi.`, rows: [['Omborda', `${tn(s.tons)} tonna`], ['Kuniga ketyapti', `${tn(s.perDay)} tonna`], ['Shunda oling (2 haftaga yetadi)', `${tn(need)} tonna`]], to: '/recv_tons', btn: 'Olingan tonna' };
  } },
  { key: 'spent', q: 'Shu oy pul nimaga ketdi?', a: (d, now) => {
    const l = outflows(d, span(now).month), total = l.reduce((s, [, v]) => s + v, 0);
    return { say: total ? `Jami ${money(total)} so'm ketdi, eng ko'pi: ${l[0][0]}.` : "Shu oy chiqim yo'q.", rows: l.slice(0, 8).map(([k, v]) => [k, money(v), `${Math.round(v / total * 100)}%`]), to: '/kassir?tab=xarajat', btn: 'Xarajatlar' };
  } },
  { key: 'week', q: "Bu hafta o'tgan haftadan yaxshimi?", a: (d, now) => {
    const s = span(now), a = buildReport(d, ...s.week), b = buildReport(d, ...s.prevWeek);
    const x = a.sales.totalTons, y = b.sales.totalTons;
    return { say: !y ? (x ? `Oxirgi 7 kunda ${tn(x)} tonna sotdik. Undan oldingi haftada sotuv yo'q.` : "Ikki haftada ham sotuv yo'q.") : x === y ? 'Ikkalasi teng.' : x > y ? `Yaxshi: ${Math.round((x / y - 1) * 100)}% ko'p sotdik.` : `Yo'q, ${Math.round((1 - x / y) * 100)}% kam sotdik.`,
      rows: [['Sotdik, oxirgi 7 kun', `${tn(x)} tonna`, `${money(a.sales.totalSum)} so'm`], ['Sotdik, undan oldingi 7 kun', `${tn(y)} tonna`, `${money(b.sales.totalSum)} so'm`], ['Pul keldi, oxirgi 7 kun', money(a.moneyIn)], ['Pul keldi, undan oldingi 7 kun', money(b.moneyIn)]], to: '/reports', btn: 'Hisobotlar' };
  } },
  { key: 'best', q: 'Eng yaxshi mijozlarim kim?', a: (d, now) => {
    const m = new Map(), from = now - 90 * DAY, owe = new Map(debtorsOf(d.debtRows, now).map(x => [x.key, x.sum]));
    allSalesOf(d).forEach(r => { if (rowTs(r) < from || !custId(r)) return; const g = m.get(custId(r)) || { k: custId(r), name: r.customer, sum: 0 }; g.sum += saleSumOf(r); m.set(g.k, g); });
    const l = [...m.values()].sort((a, b) => b.sum - a.sum).slice(0, 7);
    return { say: l.length ? `Oxirgi 3 oyda eng ko'p olgan: ${l[0].name}, ${money(l[0].sum)} so'm.` : "Hali sotuv yo'q.", rows: l.map(g => [g.name, money(g.sum), owe.has(g.k) ? `qarzi ${money(owe.get(g.k))}` : "qarzi yo'q"]), cards: true, to: '/customers', btn: 'Mijozlar' };
  } },
];
