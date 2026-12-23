// Mijozdan olingan pulni (qarz to'lovi yoki avans) bekor qilish: qaysi yozuvlar birga olib tashlanishini topadi. Sof funksiya.
//
// Bitta "Pul oldim" bir nechta yozuv qoldiradi: bir necha qarzga to'lov, kassaga bitta kirim va ortgani avans.
// Hammasi BIRGA qaytishi shart, aks holda pul kassada egasiz qoladi. Yangi yozuvlar `group` bilan bog'langan,
// eskilarida (group yo'q) bog'lanish vaqt tartibidan topiladi va summasi teng chiqmasa — rad etiladi.
import { rowIsCust } from './customerRef.js';

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const near = (a, b) => Math.abs(a - b) <= 1;
const who = (r) => (r.customerId != null ? { id: r.customerId, name: r.customer } : r.customer);
const CH = [['naqd', 'cashRows'], ['bank', 'bankRows'], ['click', 'clickRows']];
const no = (reason) => ({ ok: false, reason });
const UNKNOWN = "Bu eski to'lov, qaysi qarzlarga bo'lingani aniq emas. Bekor qilib bo'lmaydi.";

/**
 * @param {object} d      — { debtRows, advanceRows, cashRows, bankRows, clickRows, salesRows, soldRows, skladRows }
 * @param {object} target — { paymentId } | { advanceId } | { row } (kassa yozuvi)
 * @returns {{ ok:true, customer, date, amount, debt, advance, channel, payIds:Set, cash:Set, advIds:Set, usageId } | { ok:false, reason }}
 */
export function findPayment(d, target) {
  const debts = d.debtRows || [], advs = d.advanceRows || [];
  const pays = debts.flatMap(r => (r.payments || []).map(p => ({ p, r })));
  const cash = CH.flatMap(([ch, k]) => (d[k] || []).filter(r => r.auto && (r.sourceType === 'debt_payment' || r.sourceType === 'advance')).map(row => ({ ch, row })));

  // Eski `_pc` yozuvi: uning to'lovlari shu yozuv boshlangan paytdan keyingi amalgacha bo'lgan oraliqda.
  // (kassa qatorining id'si keyinroq, sahifa chizilganda beriladi — yuqori chegara bo'lolmaydi)
  const nextOp = (row) => Math.min(row.id, ...cash.map(x => x.row.createdAt).filter(t => t > row.createdAt));
  const oldPart = (row, r, p) => row.sourceId === `${r.id}_p${p.id}`
    || (String(row.sourceId).includes('_pc') && row.createdAt < p.id && p.id < nextOp(row) && rowIsCust(r, row.customer));

  // 1) Avansdan yopilgan qarz: kassada yozuvi yo'q, pul avansga qaytadi
  const hit = target.paymentId != null && pays.find(x => x.p.id === target.paymentId);
  if (target.paymentId != null && !hit) return no("To'lov topilmadi.");
  if (hit && hit.p.channel === 'avans') {
    const sales = new Set([...(d.salesRows || []), ...(d.soldRows || []), ...(d.skladRows || [])].map(r => r.id));
    const uses = advs.filter(a => rowIsCust(a, who(hit.r))).flatMap(a => (a.usages || []).filter(u => !sales.has(u.saleId)));
    const ops = [...new Set(uses.map(u => u.saleId))].sort((a, b) => a - b);
    const usageId = hit.p.group ?? ops.filter(id => id < hit.p.id).pop();
    const until = ops.find(id => id > usageId) ?? Infinity;
    const mine = pays.filter(({ p, r }) => p.channel === 'avans' && rowIsCust(r, who(hit.r)) && (p.group != null ? p.group === usageId : p.id > usageId && p.id < until));
    const amount = mine.reduce((s, x) => s + num(x.p.amount), 0);
    if (usageId == null || !near(amount, uses.filter(u => u.saleId === usageId).reduce((s, u) => s + num(u.amount), 0))) return no(UNKNOWN);
    return { ok: true, customer: hit.r.customer, date: hit.p.date, amount, debt: amount, advance: 0, channel: 'avans', payIds: new Set(mine.map(x => x.p.id)), cash: new Set(), advIds: new Set(), usageId };
  }

  // 2) Kassa yozuvidan boshlaymiz: to'lov qatori yoki avans ham o'ziga tegishli kassa yozuviga olib boradi
  let start;
  if (hit) {
    start = cash.filter(({ ch, row }) => ch === (hit.p.channel || 'naqd') && row.sourceType === 'debt_payment').find(({ row }) => (hit.p.group != null
      ? row.group === hit.p.group
      : row.group == null && oldPart(row, hit.r, hit.p)));
  } else if (target.advanceId != null) {
    start = cash.find(({ row }) => row.sourceType === 'advance' && row.sourceId === target.advanceId);
    // Excel'dan kiritilgan eski avansning kassada yozuvi yo'q
    if (!start) {
      const a = advs.find(r => r.id === target.advanceId);
      if (!a) return no('Avans topilmadi.');
      if (num(a.used) > 0) return no(usedText(a));
      return { ok: true, customer: a.customer, date: a.date, amount: num(a.amount), debt: 0, advance: num(a.amount), channel: null, payIds: new Set(), cash: new Set(), advIds: new Set([a.id]), usageId: null };
    }
  } else start = cash.find(({ row }) => row === target.row || row.id === target.row?.id);
  if (!start) return no(UNKNOWN);

  // 3) Shu paytda yozilgan juftini topish: qarzga to'lov + ortgani avans
  let main = start.row.sourceType === 'debt_payment' ? start : null, extra = main ? null : start;
  const partner = (a, b) => (a.row.group != null || b.row.group != null ? a.row.group === b.row.group
    : a.ch === 'bank' && b.ch === 'bank' && b.row.bankKey === '+' && a.row.bankKey && a.row.customer === b.row.customer
      && b.row.createdAt === nextOp({ ...a.row, id: Infinity }) && b.row.createdAt - a.row.createdAt < 1000);
  if (main) extra = cash.find(x => x.row.sourceType === 'advance' && partner(main, x)) || null;
  else main = cash.find(x => x.row.sourceType === 'debt_payment' && partner(x, extra)) || null;

  const payIds = new Set();
  if (main) {
    const { row, ch } = main;
    const mine = pays.filter(({ p, r }) => (p.channel || 'naqd') === ch && (row.group != null ? p.group === row.group
      : p.group == null && oldPart(row, r, p)));
    if (!near(mine.reduce((s, x) => s + num(x.p.amount), 0), num(row.amount))) return no(UNKNOWN);
    mine.forEach(x => payIds.add(x.p.id));
  }
  const adv = extra && advs.find(a => a.id === extra.row.sourceId);
  if (extra && !adv) return no(UNKNOWN);
  if (adv && num(adv.used) > 0) return no(usedText(adv));
  const debt = num(main?.row.amount), advance = num(extra?.row.amount), first = (main || extra).row;
  return {
    ok: true, customer: first.customer, date: first.date, amount: debt + advance, debt, advance, channel: start.ch, payIds,
    cash: new Set([main, extra].filter(Boolean).map(x => x.row.id)), advIds: new Set(adv ? [adv.id] : []), usageId: null,
  };
}

const fmt = (n) => Math.round(num(n)).toLocaleString('ru-RU').replace(/,/g, ' ');
const usedText = (a) => `${a.customer}ning shu pulidan ${fmt(a.used)} so'm yukka ishlatilgan.\n\nAvval o'sha sotuvni o'chiring yoki to'lovini o'zgartiring, keyin pulni bekor qiling.`;

/** Tasdiq oynasi matni: nima bo'lishini oddiy so'z bilan aytadi */
export function cancelText(x) {
  const lines = [`${x.customer}, ${x.date}: ${fmt(x.amount)} so'm.`, ''];
  if (x.debt > 0) lines.push(`Qarzi yana ${fmt(x.debt)} so'mga ko'payadi.`);
  if (x.advance > 0) lines.push(`Avansi ${fmt(x.advance)} so'mga kamayadi.`);
  if (x.channel === 'avans') lines.push(`${fmt(x.amount)} so'm avansiga qaytadi.`);
  else if (x.cash.size) lines.push(`${{ naqd: 'Naqd puldan', bank: 'Bankdan', click: 'Clickdan' }[x.channel]} ${fmt(x.amount)} so'm ayriladi.`);
  return `Shu pul bekor qilinsinmi?\n\n${lines.join('\n')}`;
}
