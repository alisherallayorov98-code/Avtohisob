// Ombor sanash (sof): omborda haqiqatda bor sement ↔ dasturdagi qoldiq.
// Qator (count_rows): { id, createdAt, date, worker, place, name, book, actual, pend, note, fixTons, fixAt, fixBy } — hammasi TONNADA.
//   place: 'wh:<ombor id>' (tonnalab) yoki 'kg:<sement turi>' (kilolab sotiladigan)
//   fixTons: rahbar qoldiqni to'g'rilagan miqdor (null — hali yo'q). Qoldiqqa FAQAT shu qo'shiladi.
import { rowTs } from './reportData.js';
import { openLoads } from './loadControl.js';

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const r3 = (n) => Math.round(n * 1000) / 1000;
const day = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const EXACT = 0.05; // 50 kg (bitta qop) gacha farq — to'g'ri chiqdi
export const isExact = (d) => Math.abs(d) <= EXACT + 1e-9;

export const whPlace = (id) => `wh:${id}`;
export const kgPlace = (type) => `kg:${type}`;

/** Shu joy bo'yicha rahbar to'g'rilagan tonnalar yig'indisi */
export const fixSum = (rows, test) => (rows || []).reduce((s, r) => s + (r.fixTons != null && test(r.place) ? num(r.fixTons) : 0), 0);

/** Har joyning eng oxirgi sanashi: Map(place → qator) */
export function lastCounts(rows) {
  const m = new Map();
  (rows || []).forEach(r => { const p = m.get(r.place); if (!p || num(r.createdAt) >= num(p.createdAt)) m.set(r.place, r); });
  return m;
}

/**
 * Sanashdan KEYIN yozilgan, lekin sanashdan OLDINGI kunga tegishli harakatlar (tonna, + kirim / − chiqim).
 * Kechikib yozilgan sotuv kamomadning bir qismini tushuntiradi: farq shuncha o'zi kichrayadi.
 * Sanash kunining o'zidagi harakat oldin-keyinligi noma'lum — oddiy harakat deb olinadi.
 */
export function lateTons(row, d, whOf) {
  const wh = String(row.place).startsWith('wh:') ? row.place.slice(3) : null;
  const type = wh === null ? String(row.place).slice(3) : null;
  const late = (r) => num(r.createdAt || r.id) > num(row.createdAt) && day(rowTs(r)) < day(num(row.createdAt));
  let t = 0;
  const kg = new Map();
  (d.skladRows || []).forEach(r => {
    if (r.type === 'kirim' && r.sourceId != null) kg.set(r.sourceId, (kg.get(r.sourceId) || 0) + num(r.kg) / 1000);
    if (type !== null && r.cementType === type && late(r)) t += num(r.kg) / 1000;
  });
  if (wh === null) return r3(t);
  const pend = new Set(row.pend || []);
  (d.recvRows || []).forEach(r => { if (!r.pending && whOf(r) === wh && (late(r) || pend.has(r.id))) t += Math.max(0, num(r.tons) - (kg.get(r.id) || 0)); });
  [...(d.salesRows || []), ...(d.soldRows || [])].forEach(r => { if (whOf(r) === wh && late(r)) t -= num(r.tons); });
  return r3(t);
}

/** Hozirgi farq: + ortiq, − kam. */
export const diffNow = (row, d, whOf) => r3(num(row.actual) - num(row.book) - lateTons(row, d, whOf));

/** Farqning ehtimoliy sababi: { text, to, btn } yoki null */
export function reasonOf(row, diff, d, whOf) {
  if (isExact(diff)) return null;
  const t = (n) => String(r3(n)).replace('.', ',');
  if (!String(row.place).startsWith('wh:')) {
    return diff < 0
      ? { text: "Kilolab sotilgani yozilmay qolgan yoki qop yirtilgan bo'lishi mumkin.", to: '/kassir?tab=sotuv', btn: 'Kilolab sotish' }
      : { text: "Sotuv ikki marta yozilgan yoki omborga tushgan sement yozilmagan bo'lishi mumkin.", to: '/kassir?tab=sotuv', btn: 'Kilolab sotish' };
  }
  const wh = row.place.slice(3);
  if (diff < 0) {
    const lost = openLoads(d).filter(x => whOf(x.row) === wh && rowTs(x.row) <= num(row.createdAt));
    if (lost.length) return { text: `${lost.length} ta yuk (${t(lost.reduce((s, x) => s + x.left, 0))} tonna) kelgan deb yozilgan, lekin hech kimga yozilmagan. Mijozga ketgan bo'lsa, omborda kam chiqadi.`, to: '/egasiz', btn: 'Shu yuklarni yozish' };
    return { text: "Sotilgan yuk yozilmay qolgan bo'lishi mumkin. Oxirgi kunlardagi sotuvlarni tekshiring.", to: '/distribution', btn: 'Sotuvlar' };
  }
  const pend = (d.recvRows || []).filter(r => r.pending && whOf(r) === wh);
  if (pend.length) return { text: `${pend.length} ta yuk (${t(pend.reduce((s, r) => s + num(r.tons), 0))} tonna) hali tasdiqlanmagan, shuning uchun qoldiqqa kirmagan.`, to: '/recv_tons', btn: 'Yukni tasdiqlash' };
  return { text: "Kelgan yuk yozilmagan yoki bitta sotuv ikki marta yozilgan bo'lishi mumkin.", to: '/recv_tons', btn: 'Kelgan yuklar' };
}

/**
 * Rahbar hal qilishi kerak: har joyning OXIRGI sanashi, farqi hali yopilmagan.
 *   total — sanashdagi butun farq, diff — to'g'rilangandan keyin ham qolgani.
 * To'g'rilagandan keyin yozilmay qolgan sotuv kiritilsa, kamomad ikki marta ayriladi — shu yerda chiqadi (redo).
 */
export function openCounts(d, whOf) {
  return [...lastCounts(d.countRows).values()].map(row => {
    const total = diffNow(row, d, whOf);
    return { row, total, diff: r3(total - num(row.fixTons)), redo: row.fixTons != null };
  }).filter(x => !isExact(x.diff));
}
