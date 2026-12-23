// ─────────────────────────────────────────────────────────────────────────────
// Sement moduli — backend bilan aloqa (AutoHisob serveri, `/api/sement`).
// Har bir himoyalangan so'rovga Authorization: Bearer <token>. Token muddati tugasa (401) — chiqib,
// kirish oynasiga qaytadi.
//
// Telegram bot / SMS bu versiyada YO'Q: ularga tegishli funksiyalar tarmoqqa chiqmaydi, "o'chiq" javob qaytaradi
// (chaqiruvchi kodlar xatoni jim yutadi, shuning uchun sahifalar buzilmaydi).
// ─────────────────────────────────────────────────────────────────────────────
import { sementStorage } from './storage';

const MAIN_API = (import.meta.env.VITE_API_URL || 'http://localhost:3001/api').replace(/\/$/, '');
const API_URL = `${MAIN_API}/sement`;
const TOKEN_KEY = 'auth_token';

const getToken = () => sementStorage.getItem(TOKEN_KEY);
const setToken = (t) => { if (t) sementStorage.setItem(TOKEN_KEY, t); else sementStorage.removeItem(TOKEN_KEY); };

async function req(path, options = {}, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });

  if (res.status === 401 && auth) {
    setToken(null);
    if (typeof window !== 'undefined') window.location.reload();
    throw new Error('Avtorizatsiya muddati tugadi');
  }
  if (!res.ok) {
    let msg = `API xatosi (${res.status})`;
    try { const j = await res.json(); if (j?.error) msg = j.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

async function writeState(method, data, path = '/state') {
  const token = getToken();
  // Internet osilib qolsa so'rov cheksiz kutmasin — keyingi saqlash shuni kutib turadi
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 120000);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method, signal: stop.signal,
      headers: { 'Content-Type': data instanceof Blob ? 'application/octet-stream' : 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: data instanceof Blob ? data : JSON.stringify(data),
    });
    const body = await res.json().catch(() => null);
    if (res.status === 409 && body?.reload) {
      if (typeof window !== 'undefined') {
        alert('Baza yangilangan (tozalangan). Sahifa yangilanadi.');
        window.location.reload();
      }
      return { ok: false, reload: true };
    }
    if (res.status === 401) { setToken(null); if (typeof window !== 'undefined') window.location.reload(); throw new Error('Avtorizatsiya muddati tugadi'); }
    if (!res.ok || !body) throw new Error(body?.error || `API xatosi (${res.status})`);
    return body;
  } finally { clearTimeout(timer); }
}

const disabled = () => Promise.reject(new Error("Bu imkoniyat hozircha mavjud emas"));
const EMPTY_LIST = () => Promise.resolve([]);

export const api = {
  // Auth
  login: (name, password, account = '') => req('/auth/login', { method: 'POST', body: JSON.stringify({ name, password, account }) }, { auth: false }),
  getToken,
  setToken,

  // Holat. Baza tozalangan bo'lsa server 409 { reload:true } qaytaradi —
  // bunda eski (stale) holatni qayta yozmaymiz, balki sahifani yangilaymiz.
  getState: () => req('/state'),
  // Butun holatni yozish — faqat nusxadan tiklash uchun.
  saveState: async (state) => {
    // Siqib yuboriladi: katta baza ham serverning so'rov hajmi chegarasiga sig'adi
    if (typeof CompressionStream === 'undefined') return writeState('PUT', state);
    const zipped = new Blob([JSON.stringify(state)]).stream().pipeThrough(new CompressionStream('gzip'));
    return writeState('PUT', await new Response(zipped).blob(), '/state/file');
  },
  // Faqat o'zgargan yozuvlar. `changes` bo'sh bo'lsa — boshqalarning o'zgarishlarini so'rash.
  patchState: (base, changes) => writeState('PATCH', { base, changes }),

  // Audit / Nazorat jurnali (admin)
  getAudit: (limit = 1000) => req(`/audit?limit=${limit}`),

  health: () => req('/health', {}, { auth: false }),

  // ── 1-versiyada O'CHIQ: Telegram bot, SMS, haydovchi boti, zayavka boti, server resurslari ──
  getBotOrders: EMPTY_LIST,
  clearBotOrders: () => Promise.resolve({ ok: true }),
  getSystem: disabled,
  getTgContacts: () => Promise.resolve({ contacts: [], botRunning: false, smsConfigured: false }),
  notify: disabled,
  notifySale: disabled,
  notifyOrderDone: disabled,
  getPendingDriverTrips: () => Promise.resolve({ ok: true, trips: [] }),
  approveDriverTrip: disabled,
  rejectDriverTrip: disabled,
  getDriverPhotoUrl: disabled,
  getZayavkaConfig: disabled,
  saveZayavkaConfig: disabled,
  getZayavkaLog: () => Promise.resolve({ ok: true, log: [] }),
  getTicketLog: () => Promise.resolve({ ok: true, log: [] }),
  regenerateInvite: disabled,
  getBotInfo: disabled,
  notifyDriverPayment: disabled,
  notifyCustomerSale: disabled,
  notifyCustomerPayment: disabled,
};

// ─────────────────────────────────────────────────────────────────────────────
// SUPERADMIN API (sayt egasi) — AutoHisob'ning super_admin foydalanuvchisi o'z email/paroli bilan kiradi
// (asosiy `/api/auth/login`). Tokeni alohida kalitda — tashkilot tokeni bilan aralashmaydi.
// ─────────────────────────────────────────────────────────────────────────────
const SA_TOKEN_KEY = 'sa_token';
const saGetToken = () => sementStorage.getItem(SA_TOKEN_KEY);
const saSetToken = (t) => { if (t) sementStorage.setItem(SA_TOKEN_KEY, t); else sementStorage.removeItem(SA_TOKEN_KEY); };

async function saReq(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = saGetToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  let body = null;
  try { body = await res.json(); } catch { /* bo'sh javob */ }
  if (!res.ok) {
    const err = new Error(body?.error || `Xatolik (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return body;
}

const accPath = (acc, tail) => `/sa/accounts/${encodeURIComponent(acc)}/${tail}`;

export const saApi = {
  getToken: saGetToken,
  setToken: saSetToken,
  // AutoHisob super_admin: email + parol
  login: async (email, password) => {
    const res = await fetch(`${MAIN_API}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error || body?.message || `Kirishda xatolik (${res.status})`);
    const d = body?.data || {};
    if (!d.accessToken || d.user?.role !== 'super_admin') throw new Error('Bu bo\'lim faqat sayt egasi (super_admin) uchun');
    return { token: d.accessToken, info: { name: d.user.fullName || d.user.email, resetKeySet: true } };
  },
  me: async () => {
    const r = await saReq('/sa/me');
    return { info: { name: r.name, resetKeySet: true } };
  },
  listAccounts: () => saReq('/sa/accounts'),
  createAccount: (account, adminName, password, demo = false) =>
    saReq('/sa/accounts', { method: 'POST', body: JSON.stringify({ account, adminName, password, demo }) }),
  setAccountPassword: (acc, workerName, password) =>
    saReq(accPath(acc, 'password'), { method: 'POST', body: JSON.stringify({ workerName, password }) }),
  setStatus: (acc, disabled) =>
    saReq(accPath(acc, 'status'), { method: 'POST', body: JSON.stringify({ disabled }) }),
  // Xavfli amallar: aniq tashkilot nomi + tasdiq so'zi; server oldindan zaxira oladi
  wipeAccount: (acc, opts = {}) =>
    saReq(accPath(acc, 'wipe'), { method: 'POST', body: JSON.stringify({ confirmPhrase: 'TOZALASH', confirmAccount: acc, ...opts }) }),
  deleteAccount: (acc) =>
    saReq(accPath(acc, 'delete'), { method: 'POST', body: JSON.stringify({ confirmPhrase: "O'CHIRISH", confirmAccount: acc }) }),
};

export { API_URL };
