// Excel fayli ikkinchi marta yuklansa, qarz yoki avans ikkilanib ketmasin.
import { custKey } from './customerRef.js';

const key = (r, withDate) => `${custKey(r.customer)}|${Math.round(Number(r.amount) * 100)}|${withDate ? r.date : ''}`;

/** Fayldagi qatorlarni avval yozilganlar bilan solishtiradi: { fresh, repeated }.
 *  Bitta eski yozuv faqat bitta qatorni to'xtatadi: bir kunda ikkita bir xil qarz bo'lishi mumkin.
 *  Sanasi yo'q qator mijoz va summa bo'yicha solishtiriladi (yozilganda bugungi sana qo'yiladi). */
export function splitRepeated(rows, existing) {
  const left = [...(existing || [])];
  const fresh = [], repeated = [];
  // Avval sanasi borlar: sanasiz qator ularning juftini egallab olmasin
  const hit = new Set();
  for (const dated of [true, false]) {
    (rows || []).forEach((r, n) => {
      if (!!r.date !== dated) return;
      const i = left.findIndex(e => key(e, dated) === key(r, dated));
      if (i >= 0) { left.splice(i, 1); hit.add(n); }
    });
  }
  (rows || []).forEach((r, n) => (hit.has(n) ? repeated : fresh).push(r));
  return { fresh, repeated };
}
