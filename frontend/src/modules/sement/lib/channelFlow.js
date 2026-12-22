// ─────────────────────────────────────────────────────────────────────────────
// Bitta kanal (bank yoki Click) bo'yicha HAMMA pul harakati — bitta ro'yxatda.
//
// Ilgari Bank/Click sahifasi faqat o'z ro'yxatini (bankIncomeRows) ko'rsatardi,
// Kassirda "Bank" kanali bilan yozilgan pul, oylik va zavodga to'lov esa u yerda
// ko'rinmasdi: qoldiq bitta, ro'yxat jamisi boshqa chiqardi.
//
// INVARIANT (channelFlow.test.js): boshlang'ich qoldiq + kirdi − chiqdi = qoldiq.
// ─────────────────────────────────────────────────────────────────────────────
import { sortByDateDesc } from './dateRange.js';
import { isTransferRow } from './transferRow.js';

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const text = (d) => String((d && typeof d === 'object' ? d.latn : d) || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();

const WHAT = {
  sale: 'Sotuv', sold: 'Sotuv', sklad_sale: 'Kilolab sotuv', debt_payment: "Qarz to'lovi", advance: 'Avans',
  salary: 'Oylik', supplier_payment: "Zavodga to'lov", driver: 'Haydovchiga', recv: 'Zavod yuki',
};

/** Avtomatik yozuv izohidagi ism: "Oylik: Sardor" → "Sardor" */
const nameIn = (d) => { const m = d.match(/:\s*([^(|—]+)/); return m ? m[1].trim() : ''; };

export function channelFlow({ rows = [], incomeRows = [], expenseRows = [], soldRows = [], salesRows = [], channel }) {
  const buyer = new Map(salesRows.map(r => [r.id, r.customer]));
  const one = (r, amount, from) => {
    const note = text(r.desc);
    const move = isTransferRow(r);
    const who = r.customer || (r.sourceType === 'sale' && buyer.get(r.sourceId)) || (r.auto ? nameIn(note) : '');
    return {
      id: r.id, key: `${from}-${r.id}`, createdAt: r.createdAt || r.id, date: r.date, amount, from, row: r, who,
      what: move ? "Ko'chirish" : WHAT[r.sourceType] || r.expenseType || (amount >= 0 ? 'Pul keldi' : 'Pul ketdi'),
      // Avtomatik izoh "nima" va "kim"ni takrorlaydi — ikkinchi marta yozilmaydi
      note: r.auto ? '' : note,
      worker: r.worker || '',
    };
  };
  return sortByDateDesc([
    ...rows.map(r => one(r, num(r.amount), 'rows')),
    ...incomeRows.map(r => one(r, num(r.amount), 'income')),
    ...expenseRows.map(r => one(r, -num(r.amount), 'expense')),
    ...soldRows.filter(r => (r.paymentChannel || 'naqd') === channel).map(r => one({ ...r, desc: '', sourceType: 'sold', auto: true }, num(r.tons) * num(r.pricePerTon), 'sold')),
  ]);
}

export const flowIn  = (list) => list.reduce((s, r) => s + Math.max(0, r.amount), 0);
export const flowOut = (list) => list.reduce((s, r) => s + Math.max(0, -r.amount), 0);
