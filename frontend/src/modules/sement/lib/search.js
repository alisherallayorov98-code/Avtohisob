// Tepadagi umumiy qidiruv: mijoz (ism, telefon, manzil), yozuv izohi/summasi/mashinasi, zavoddan kelgan mashina.
// Har ro'yxat bir marta aylanadi — minglab yukda ham har harfda sekinlashmaydi. React yo'q: testlanadi.
import { nameKey } from './customerRef.js';

const num = (v) => Number(v || 0);
const flat = (v) => nameKey(v).replace(/[\s+()-]/g, '');

export function searchAll(d, q, limit = 12) {
  const text = nameKey(q), tight = flat(q);
  if (text.length < 2) return null;
  const digits = /^\d+$/.test(tight) ? tight : '';
  const has = (v) => !!v && (nameKey(v).includes(text) || (!!tight && flat(v).includes(tight)));
  // Qisqa raqam ("12") har summada uchraydi: summa 4 raqamdan, tonna esa aynan teng bo'lsa topiladi
  const sum = (v) => digits.length >= 4 && String(Math.round(num(v))).includes(digits);
  const ton = (v) => num(v) > 0 && num(v) === Number(String(q).trim().replace(',', '.'));

  const list = [], byId = new Map(), byName = new Map();
  const add = (c) => {
    const it = { name: String(c.name).trim(), phone: c.phone || '', inBase: c.id != null, debt: 0, own: has(c.name) || has(c.phone) || has(c.address), why: '' };
    list.push(it); byName.set(nameKey(c.name), it); if (c.id != null) byId.set(c.id, it);
    return it;
  };
  (d.customers || []).forEach(add);
  const owner = (r) => (r.customerId != null && byId.get(r.customerId)) || (nameKey(r.customer) ? byName.get(nameKey(r.customer)) || add({ name: r.customer }) : null);
  const walk = (rows, why) => (rows || []).forEach(r => {
    const it = owner(r);
    if (it && !it.why) { const w = why(r); if (w) it.why = `${w}${r.date ? `, ${r.date}` : ''}`; }
    return it;
  });
  const note = (r) => has(r.note) && `izohida: ${String(r.note).slice(0, 40)}`;
  (d.debtRows || []).forEach(r => { const it = owner(r); if (it) it.debt += Math.max(0, num(r.amount) - num(r.paid)); });
  walk(d.debtRows, r => (sum(r.amount) ? 'qarz summasi' : note(r)));
  walk(d.advanceRows, r => (sum(r.amount) ? 'avans summasi' : note(r)));
  const sale = (r) => (has(r.vehicleNo) ? `mashina ${r.vehicleNo}` : sum(num(r.tons) * num(r.pricePerTon)) || sum(r.pricePerTon) ? 'yuk summasi' : ton(r.tons) ? `${r.tons} tonna olgan` : note(r));
  walk(d.salesRows, sale); walk(d.soldRows, sale);
  walk((d.skladRows || []).filter(r => r.type === 'chiqim'), r => (sum(r.amount) ? 'kilolab savdo summasi' : note(r)));
  walk(d.tgOrders, r => (ton(r.tons) ? `${r.tons} tonna zakaz` : note(r)));

  const found = list.filter(c => c.own || c.why).sort((a, b) => b.own - a.own || b.debt - a.debt);
  const trucks = [...(d.recvRows || [])].reverse().filter(r => has(r.vehicleNo) || has(r.source) || has(r.brand) || has(r.contractNo));
  return { customers: found.slice(0, limit), more: Math.max(0, found.length - limit), trucks: trucks.slice(0, 5), moreTrucks: Math.max(0, trucks.length - 5) };
}
