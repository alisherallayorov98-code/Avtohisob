// ─────────────────────────────────────────────────────────────────────────────
// Bank fayli (oborotka) ikki marta yuklansa yoki o'sha pul Kassirda allaqachon
// yozilgan bo'lsa — pul ikki marta hisoblanib ketmasligi uchun.
// ─────────────────────────────────────────────────────────────────────────────
import { parseRu } from './dateRange.js';

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

/** Bank qatorining o'zgarmas belgisi (izoh keyin tahrirlansa ham saqlanib qoladi) */
export const bankKey = (r) => `${r.date || ''}|${r.type === 'chiqim' ? '-' : '+'}${num(r.amount)}|${hash(`${norm(r.orgName)}|${norm(r.naznachenie)}`)}`;

/**
 * Oldin yuklangan qatorlarni ajratadi. Bitta faylda ikkita bir xil to'lov bo'lishi
 * mumkin, shuning uchun SONI bo'yicha solishtiriladi: 2 ta bor, 1 tasi yozilgan → 1 tasi yangi.
 */
export function splitImported(fileRows, knownKeys) {
  const left = new Map();
  for (const k of knownKeys) if (k) left.set(k, (left.get(k) || 0) + 1);
  const fresh = [], old = [];
  for (const r of fileRows) {
    const k = bankKey(r), n = left.get(k) || 0;
    if (n > 0) { left.set(k, n - 1); old.push(r); } else fresh.push(r);
  }
  return { fresh, old };
}

/** Shu pul qo'lda yozilganmi: summasi va yo'nalishi bir xil, sanasi 3 kun ichida, bank faylidan kelmagan */
export function writtenByHand(pending, list, days = 3) {
  const want = pending.type === 'chiqim' ? -num(pending.amount) : num(pending.amount);
  const at = parseRu(pending.date);
  return list.find(r => Math.abs(r.amount - want) < 0.01 && !r.row.bankKey &&
    (Number.isNaN(at) || Math.abs(parseRu(r.date) - at) <= days * 864e5 + 36e5)) || null;
}
