// Faqat O'ZGARGAN yozuvlarni serverga yuborish (PATCH /state) — brauzer tomoni, sof funksiyalar.
// Server tomoni: backend/src/modules/sement/lib/statePatch.ts (o'zgarish ko'rinishlari o'sha yerda yozilgan).
// Ikkalasi bir xil qo'llashi kerak: umumiy misollar backend `lib/__fixtures__/patch-cases.json`da, ikkala test ham o'qiydi.

// Qator ichidagi ro'yxat va uning yig'indisi (qarz to'lovlari, avans sarflari)
const ROW_LISTS = { debt_rows: [['payments', 'paid']], advance_rows: [['usages', 'used']] };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const arr = (v) => (Array.isArray(v) ? v : []);

/** Kalitlar tartibi va `undefined` ahamiyatsiz tenglik */
export function same(a, b) {
  if (a === b) return true;
  if (a !== a && (b === null || b !== b)) return true; // NaN JSON'da null bo'lib ketadi
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  for (const k of Object.keys(a)) if (!same(a[k], b[k])) return false;
  for (const k of Object.keys(b)) if (b[k] !== undefined && a[k] === undefined) return false;
  return true;
}

export function isRows(v) {
  if (!Array.isArray(v)) return false;
  const ids = new Set();
  for (const r of v) {
    if (!isObj(r) || r.id === undefined || ids.has(r.id)) return false;
    ids.add(r.id);
  }
  return true;
}
const isList = (v) => Array.isArray(v) && v.every(x => typeof x === 'string' || typeof x === 'number') && new Set(v).size === v.length;

// ── Farqni topish ────────────────────────────────────────────────────────────
function diffObj(a, b, skip = []) {
  const f = {}, x = [];
  for (const k of Object.keys(b)) if (!skip.includes(k) && b[k] !== undefined && !same(a[k], b[k])) f[k] = b[k];
  for (const k of Object.keys(a)) if (!skip.includes(k) && a[k] !== undefined && b[k] === undefined) x.push(k);
  return { ...(Object.keys(f).length ? { f } : {}), ...(x.length ? { x } : {}) };
}

function diffRow(key, a, b) {
  const skip = [], l = {};
  for (const [list, sum] of ROW_LISTS[key] || []) {
    const A = a[list] || [], B = b[list] || [];
    if (same(A, B) || !isRows(A) || !isRows(B)) continue;
    const old = new Map(A.map(p => [p.id, p])), up = B.filter(p => !same(old.get(p.id), p)), now = new Set(B.map(p => p.id)), del = A.filter(p => !now.has(p.id)).map(p => p.id);
    l[list] = { ...(up.length ? { up } : {}), ...(del.length ? { del } : {}) };
    skip.push(list);
    // Yig'indi ro'yxatga mos o'zgargan bo'lsa alohida yuborilmaydi — server o'zi suradi
    const delta = B.reduce((s, p) => s + num(p.amount), 0) - A.reduce((s, p) => s + num(p.amount), 0);
    if (Math.abs(num(b[sum]) - num(a[sum]) - delta) < 0.005) skip.push(sum);
  }
  const d = { ...diffObj(a, b, skip), ...(skip.length ? { l } : {}) };
  return Object.keys(d).length ? { id: b.id, ...d } : null;
}

/** Bitta bo'limdagi o'zgarish; farq bo'lmasa null */
export function diffKey(key, a, b) {
  if (a === b || b === undefined) return null;
  if (isRows(a) && isRows(b)) {
    const old = new Map(a.map(r => [r.id, r])), up = [], set = [];
    for (const r of b) {
      const o = old.get(r.id);
      if (!o) up.push(r);
      else if (o !== r) { const s = diffRow(key, o, r); if (s) set.push(s); }
      old.delete(r.id);
    }
    const del = [...old.keys()];
    if (!up.length && !set.length && !del.length) return null;
    return { key, ...(up.length ? { up } : {}), ...(set.length ? { set } : {}), ...(del.length ? { del } : {}) };
  }
  if (same(a, b)) return null;
  if (isObj(a) && isObj(b)) return { key, map: diffObj(a, b) };
  if (isList(a) && isList(b)) {
    const add = b.filter(v => !a.includes(v)), del = a.filter(v => !b.includes(v));
    return add.length || del.length ? { key, list: { add, del } } : null;
  }
  return { key, val: b };
}

export const diffChanges = (base, local) => Object.keys(local).map(k => diffKey(k, base[k], local[k])).filter(Boolean);

// ── Qo'llash (server bilan bir xil) ──────────────────────────────────────────
const patchObj = (o, f, x) => {
  const out = { ...o, ...(f || {}) };
  for (const k of arr(x)) delete out[k];
  return out;
};

function patchRow(key, row, s) {
  let out = row;
  for (const [list, sum] of ROW_LISTS[key] || []) {
    const c = s.l?.[list];
    if (!c) continue;
    const items = new Map(arr(row[list]).map(p => [p.id, p]));
    let delta = 0;
    for (const id of arr(c.del)) if (items.has(id)) { delta -= num(items.get(id).amount); items.delete(id); }
    for (const p of arr(c.up)) { delta += num(p.amount) - num(items.get(p.id)?.amount); items.set(p.id, p); }
    out = { ...out, [list]: [...items.values()], [sum]: num(row[sum]) + delta };
  }
  return patchObj(out, s.f, s.x);
}

export function applyChange(cur, c) {
  if (!c) return cur;
  if ('val' in c) return c.val;
  if (c.map) return patchObj(isObj(cur) ? cur : {}, c.map.f, c.map.x);
  if (c.list) {
    const kept = arr(cur).filter(v => !arr(c.list.del).includes(v));
    return [...kept, ...arr(c.list.add).filter(v => !kept.includes(v))];
  }
  const del = new Set(arr(c.del)), sets = new Map(arr(c.set).map(s => [s.id, s])), ups = new Map(arr(c.up).map(r => [r.id, r]));
  const rows = [];
  for (const r of arr(cur)) {
    if (del.has(r.id)) continue;
    const u = ups.get(r.id), s = sets.get(r.id);
    if (u) ups.delete(r.id);
    rows.push(u ? { ...r, ...u } : s ? patchRow(c.key, r, s) : r);
  }
  return [...rows, ...ups.values()];
}

// ── Server javobini qabul qilish ─────────────────────────────────────────────
/** Server aytgan qatorlar bilan yangilangan bo'limlar: { key: qiymat }. Mos kelgan qator o'sha obyekt bo'lib qoladi. */
export function withDelta(state, delta) {
  const out = {};
  for (const [key, v] of Object.entries(delta.vals || {})) out[key] = same(state[key], v) ? state[key] : v;
  for (const [key, { up = [], del = [] }] of Object.entries(delta.rows || {})) {
    const byId = new Map(up.map(r => [r.id, r])), gone = new Set(del);
    let changed = false;
    const rows = [];
    for (const r of arr(state[key])) {
      if (gone.has(r.id)) { changed = true; continue; }
      const n = byId.get(r.id);
      byId.delete(r.id);
      if (n && !same(r, n)) { rows.push(n); changed = true; } else rows.push(r);
    }
    out[key] = changed || byId.size ? [...rows, ...byId.values()] : state[key];
  }
  return out;
}

/** Ekrandagi qiymat: serverniki + shu orada (so'rov ketayotganda) kiritilgan, hali yuborilmagan o'zgarish */
export const rebase = (key, base, local, remote) => (local === base ? remote : applyChange(remote, diffKey(key, base, local)));
