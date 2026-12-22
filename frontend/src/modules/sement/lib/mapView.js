// Xarita sahifasining hisobi: qaysi mijoz xaritada, qancha olgan, qanday rangda. Sof, testlanadi.
import { customerSummaryAll } from './customerSummary.js';
import { activityStatus } from './monitoring.js';

export const COLORS = { bad: '#b3261e', soon: '#d08700', ok: '#1d7a46', plain: '#0b5cad', off: '#8d949b' };

const dayTs = (r) => {
  const p = String(r.date || '').split('.').map(Number);
  return p.length === 3 && p.every(Boolean) ? new Date(p[2], p[1] - 1, p[0]).getTime() : Number(r.createdAt || r.id || 0);
};

export function periodStart(key, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (key === 'today') return new Date(y, m, d).getTime();
  if (key === 'week') return new Date(y, m, d - (now.getDay() + 6) % 7).getTime();
  if (key === 'month') return new Date(y, m, 1).getTime();
  return 0;
}

const real = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
export const placeOf = (c, byPhone) => (real(c.lat) && real(c.lon) ? { lat: Number(c.lat), lon: Number(c.lon) } : (c.phone && byPhone?.(c.phone)) || null);

/** Joyi belgilangan mijozlar. Davr bo'yicha ham kilolab savdo qo'shiladi, mijoz id yoki ism bilan topiladi. */
export function mapCustomers(data, { period = 'all', globalDays = 14, byPhone, now = new Date() } = {}) {
  const all = customerSummaryAll(data);
  const from = periodStart(period, now);
  const cut = (rows) => (rows || []).filter(r => dayTs(r) >= from);
  const some = period === 'all' ? all : customerSummaryAll({ customers: data.customers, salesRows: cut(data.salesRows), soldRows: cut(data.soldRows), skladRows: cut(data.skladRows) });
  return (data.customers || []).flatMap(c => {
    const loc = placeOf(c, byPhone);
    if (!loc) return [];
    const s = all.get(c.id), p = some.get(c.id);
    return [{ c, loc, tons: s.totalTon, debt: s.qolganQarz, periodTons: p.totalTon, periodSum: p.totalXarid, act: c.monitored ? activityStatus(s, c, globalDays, now.getTime()) : null }];
  });
}

export function toneOf(m, mode) {
  if (mode === 'debt') return m.debt > 0 ? 'bad' : 'ok';
  if (mode === 'period') return m.periodTons > 0 ? 'ok' : 'off';
  if (!m.act) return 'plain';
  return { ok: 'ok', warning: 'soon', alert: 'bad', never: 'bad' }[m.act.status.key] || 'plain';
}

/** Nuqta kattaligi: ko'p sement olgan mijoz kattaroq */
export const radiusOf = (tons) => Math.max(8, Math.min(24, 8 + Math.sqrt(Math.max(0, Number(tons) || 0)) * 1.4));
