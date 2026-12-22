// "Egasiz yuklar" nazorati (sof): zavoddan kelgan yuk mijozga YOZILDIMI yoki omborga TUSHDIMI?
// Yuk mashinadan tushmay to'g'ri mijozga ketsa-yu yozilmasa — qarz ham paydo bo'lmaydi, pul yo'qoladi.
import { rowTs } from './reportData.js';

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const day = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const daysBetween = (ts, now) => Math.round((day(now) - day(ts)) / 864e5);
const MIN = 0.05; // 50 kg gacha farq — tarozi xatosi

/** Yukdan sotuvga va chakana skladga ketgan tonna: Map(recvId → tonna) */
export function usedByLoad(salesRows, skladRows) {
  const m = new Map();
  const add = (id, t) => m.set(id, (m.get(id) || 0) + t);
  (salesRows || []).forEach(s => { if (s.recvId != null) add(s.recvId, num(s.tons)); });
  (skladRows || []).forEach(r => { if (r.type === 'kirim' && r.sourceId != null) add(r.sourceId, num(r.kg) / 1000); });
  return m;
}

/**
 * Egasiz yuklar, eskisi tepada: [{ row, left, days }].
 * Yukka bog'lanmagan sotuv ("Yuk taqsimlash" sahifasidan) avval boshlang'ich qoldiq va omborga
 * tushgan yuklardan ketgan deb olinadi; faqat ortgani egasiz yuklarni yopadi (tonnasi teng yuk
 * birinchi, keyin eng eskisi). Shu sabab ombordan sotilgani yo'qolgan yukni yashirib qo'ymaydi.
 */
export function openLoads(data, now = Date.now(), maxDays = 90) {
  const ok = (data.recvRows || []).filter(r => !r.pending && num(r.tons) > 0);
  const used = usedByLoad(data.salesRows, data.skladRows);
  const ids = new Set(ok.map(r => r.id));
  const rest = ok.map(row => ({ row, left: num(row.tons) - (used.get(row.id) || 0), ts: rowTs(row) })).filter(x => x.left > MIN);
  let stock = num(data.cementOpening?.tons) + rest.filter(x => x.row.toStock).reduce((s, x) => s + x.left, 0);
  const open = rest.filter(x => !x.row.toStock).sort((a, b) => a.ts - b.ts);

  const free = [...(data.salesRows || []), ...(data.soldRows || [])]
    .filter(s => s.recvId == null || !ids.has(s.recvId)).map(s => ({ t: num(s.tons), ts: rowTs(s) })).sort((a, b) => a.ts - b.ts);
  const over = [];
  free.forEach(s => { const a = Math.min(Math.max(0, stock), s.t); stock -= a; if (s.t - a > MIN) over.push({ t: s.t - a, ts: s.ts }); });
  over.forEach(s => {
    const same = open.find(x => x.left > MIN && Math.abs(x.left - s.t) < MIN && Math.abs(daysBetween(x.ts, s.ts)) <= 3);
    if (same) { same.left = 0; s.t = 0; }
  });
  over.forEach(s => open.forEach(x => { if (s.t <= 0 || x.left <= 0) return; const a = Math.min(s.t, x.left); x.left -= a; s.t -= a; }));

  return open.filter(x => x.left > MIN).map(x => ({ row: x.row, left: Math.round(x.left * 1000) / 1000, days: Math.max(0, daysBetween(x.ts, now)) })).filter(x => x.days <= maxDays);
}

/** Shu yukniki bo'lishi mumkin bo'lgan, lekin bog'lanmagan sotuvlar (tonnasi teng, kuni yaqin). */
export function likelySales(load, salesRows) {
  return (salesRows || []).filter(s => s.recvId == null && Math.abs(num(s.tons) - load.left) < MIN)
    .map(s => ({ s, d: daysBetween(rowTs(load.row), rowTs(s)) })).filter(x => x.d >= -1 && x.d <= 3)
    .sort((a, b) => Math.abs(a.d) - Math.abs(b.d)).slice(0, 3).map(x => x.s);
}

const LAT = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y', З: 'Z', Д: 'D', Л: 'L' };
export const plate = (v) => String(v || '').toUpperCase().replace(/[^0-9A-ZА-ЯЁ]/g, '').replace(/[А-ЯЁ]/g, c => LAT[c] || c);

/**
 * Zavod fayli ↔ dasturdagi yuklar. Bir fayl ikki marta yuklansa yuk ikkilanmasin,
 * zavod keyin tuzatgan narx yoki tonna esa ko'rinsin.
 * Qaytadi: { yangi: [fayl qatori], bor: soni, farq: [{ row, file, price, tons }], faylda_yoq: [yuk] }
 */
export function matchImport(fileRows, recvRows) {
  const key = (r) => `${plate(r.vehicleNo)}|${r.date || ''}`;
  const time = (r) => String(r.factoryTime || '').trim();
  const pool = new Map();
  (recvRows || []).forEach(r => { const k = key(r); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(r); });
  const taken = new Set(), out = { yangi: [], bor: 0, farq: [], faylda_yoq: [] };
  const hit = new Map();
  const pass = (test) => (fileRows || []).forEach((f, i) => {
    if (hit.has(i) || !plate(f.vehicleNo) || !f.date) return;
    const r = (pool.get(key(f)) || []).find(x => !taken.has(x.id) && test(f, x));
    if (r) { taken.add(r.id); hit.set(i, r); }
  });
  const sameTons = (f, r) => Math.abs(num(f.tons) - num(r.tons)) < 0.001;
  // Aynan shu soatdagi yuk → keyin soati yozilmagan, tonnasi teng yuk
  pass((f, r) => time(f) && time(f) === time(r) && sameTons(f, r));
  pass((f, r) => time(f) && time(f) === time(r));
  pass((f, r) => (!time(f) || !time(r)) && sameTons(f, r));
  (fileRows || []).forEach((f, i) => {
    const r = hit.get(i);
    if (!r) { out.yangi.push(f); return; }
    const price = num(f.pricePerTon) > 0 && Math.abs(num(f.pricePerTon) - num(r.pricePerTon)) > 0.5;
    const tons = !sameTons(f, r);
    if (price || tons) out.farq.push({ row: r, file: f, price, tons }); else out.bor += 1;
  });
  // Fayl qamragan zavod va kunlarda dasturda bor, faylda yo'q yuklar
  const src = new Set((fileRows || []).map(f => `${String(f.source || '').trim().toLowerCase()}|${f.date || ''}`));
  out.faylda_yoq = (recvRows || []).filter(r => !taken.has(r.id) && src.has(`${String(r.source || '').trim().toLowerCase()}|${r.date || ''}`));
  return out;
}

/**
 * Zavod narxi tuzatilganda qaysi sotuvlarga tegadi.
 * changes: [{ row, price }]. Qaytadi: [{ sale, from, to, how }]:
 *   how 'qarz' — narxi o'zgarishi mumkin; 'puli-olingan' — naqd/bank/click, tegilmaydi.
 */
export function priceEffect(changes, salesRows, add = null) {
  const m = new Map(changes.map(c => [c.row.id, num(c.price) - num(c.row.pricePerTon)]));
  return (salesRows || []).filter(s => s.recvId != null && m.has(s.recvId)).map(s => {
    const from = num(s.pricePerTon);
    const debt = s.paymentChannel === 'nasiya' || s.paymentChannel === 'avans';
    return { sale: s, from, to: Math.max(0, from + (add === null ? m.get(s.recvId) : num(add))), how: debt ? 'qarz' : 'puli-olingan' };
  });
}

/**
 * To'lovi bor qarzning summasini joyida to'g'rilash (to'lovlar saqlanadi).
 * Qaytadi: yangi qarz summasi yoki null — mijoz yangi narxdan ko'p to'lab qo'ygan.
 */
export function debtAfterPrice(sale, debt, price) {
  const amount = Math.round(num(sale.tons) * num(price) - num(sale.advanceUsed));
  return amount >= num(debt.paid) ? amount : null;
}
