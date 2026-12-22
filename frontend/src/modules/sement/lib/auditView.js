// "Kim nima qildi" jurnalini oddiy so'zga aylantirish (sof).
const DID = { create: "Qo'shdi", update: "O'zgartirdi", delete: "O'chirdi" };
const FIELD = { amount: 'Summa', date: 'Sana', tons: 'Tonna', pricePerTon: 'Narx', paid: "To'langan", role: 'Lavozim', password: 'Parol', status: 'Holat', customer: 'Mijoz', desc: 'Izoh', fixTons: "Qoldiqni to'g'rilash, tonna", actual: 'Sanalgani' };
const ROLE = { admin: 'rahbar', kassir: 'kassir', sotuvchi: 'sotuvchi', omborchi: 'omborchi' };
const MONEY = ['amount', 'pricePerTon', 'paid'];

const text = (v) => String((v && typeof v === 'object' ? v.latn : v) ?? '').replace(/^[^\p{L}\p{N}-]+/u, '').trim();
const show = (field, v) => {
  if (v === '' || v == null) return "bo'sh";
  if (MONEY.includes(field) && isFinite(Number(v))) return Number(v).toLocaleString('ru-RU');
  if (field === 'role') return ROLE[v] || String(v);
  return text(v) || "bo'sh";
};

export const didOf = (e) => DID[e.action] || e.action || '';
export const roleOf = (e) => ROLE[e.role] || '';
export const textOf = (e) => text(e.text);
export const levelOf = (e) => {
  const s = (e.flags || []).map(f => f.severity);
  return s.includes('critical') ? 'critical' : s.length ? 'check' : '';
};
export const changesOf = (e) => (e.changes || []).map(c => c.field === 'password' ? "Parol almashtirildi" : `${FIELD[c.field] || c.field}: ${show(c.field, c.from)} edi, ${show(c.field, c.to)} bo'ldi`);
export const warnOf = (e) => [...new Set((e.flags || []).map(f => String(f.text || '').replace(/(?<![\d.])\d{4,}(?![\d.])/g, n => Number(n).toLocaleString('ru-RU'))))];

/** Nazorat sahifasidagi filtrlar. from/to — 'yyyy-oo-kk', yozuv SERVER vaqti bo'yicha. */
export function filterLog(entries, { level = 'all', who = '', q = '', from = '', to = '' } = {}) {
  const a = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
  const b = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity;
  const s = q.trim().toLowerCase();
  return (entries || []).filter(e => e.ts >= a && e.ts <= b && (!who || e.userName === who)
    && (level === 'all' || (level === 'critical' ? levelOf(e) === 'critical' : !!levelOf(e)))
    && (!s || `${e.userName || ''} ${e.label || ''} ${text(e.text)}`.toLowerCase().includes(s)));
}
