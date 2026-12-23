// Sinov muhiti: HAQIQIY DataContext.jsx (va server qoidalari) brauzersiz, bazasiz ishlaydi.
// React o'rniga kichik almashtirgich, vaqt va tarmoq soxta. Yangi kutubxona kerak emas (esbuild — Vite bilan birga keladi).
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONT = path.resolve(HERE, '../..');
const BACK = path.resolve(HERE, '../../../../../../backend/src/modules/sement');

const swap = (map) => ({
  name: 'swap',
  setup(b) {
    b.onResolve({ filter: /.*/ }, a => { const k = Object.keys(map).find(x => a.path === x || a.path.endsWith('/' + x)); return k ? { path: k, namespace: 'swap' } : null; });
    b.onLoad({ filter: /.*/, namespace: 'swap' }, a => ({ contents: map[a.path], loader: 'js' }));
  },
});

const made = new Map();
const bundle = (entry, map) => {
  if (!made.has(entry)) made.set(entry, build({
    entryPoints: [entry], bundle: true, write: false, format: 'iife', globalName: 'M', target: 'es2022', logLevel: 'silent',
    loader: { '.js': 'jsx' }, jsx: 'transform', tsconfigRaw: '{}', plugins: [swap(map)],
  }).then(r => r.outputFiles[0].text));
  return made.get(entry);
};

// ── Soxta soat: hamma foydalanuvchi va server bitta vaqtda yashaydi ──────────
export function makeClock(start = '2026-12-01T09:00:00') {
  let now = new Date(start).getTime(), seq = 0;
  const jobs = new Map();
  const add = (fn, ms, every) => { jobs.set(++seq, { fn, at: now + Math.max(0, ms || 0), every }); return seq; };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return now; }
  }
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise(r => setImmediate(r)); };
  return {
    Date: FakeDate, settle, now: () => now,
    setTimeout: (f, ms) => add(f, ms, 0), setInterval: (f, ms) => add(f, ms, ms), clear: (id) => { jobs.delete(id); },
    /** Vaqtni oldinga surish: navbatdagi ishlar o'z vaqtida bajariladi */
    async tick(ms) {
      const end = now + ms;
      for (;;) {
        await settle();
        const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        const [id, j] = next;
        now = Math.max(now, j.at);
        if (j.every) j.at = now + j.every; else jobs.delete(id);
        j.fn();
      }
      now = end;
      await settle();
    },
  };
}

// ── Kichik React: bitta komponent, hook'lar tartib bilan ─────────────────────
function makeReact(onDirty) {
  const cells = [];
  let i = 0, fx = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  const useState = (init) => {
    const k = i++;
    if (!cells[k]) {
      const c = cells[k] = { v: typeof init === 'function' ? init() : init, q: [] };
      c.set = (u) => { c.q.push(u); onDirty(); };
    }
    const c = cells[k];
    while (c.q.length) { const u = c.q.shift(); c.v = typeof u === 'function' ? u(c.v) : u; }
    return [c.v, c.set];
  };
  const useRef = (v) => { const k = i++; return (cells[k] ||= { current: v }); };
  const useMemo = (f, d) => { const k = i++, c = cells[k]; if (!c || !same(c.d, d)) cells[k] = { d, v: f() }; return cells[k].v; };
  const useEffect = (f, d) => { const k = i++; fx.push([k, f, d]); };
  const createContext = () => ({ Provider: 'provider' });
  return {
    React: { useState, useRef, useMemo, useEffect, createContext, useCallback: (f, d) => useMemo(() => f, d), useContext: () => null, createElement: (type, props) => ({ type, props }) },
    run(comp) {
      i = 0; fx = [];
      const out = comp();
      for (const [k, f, d] of fx) {
        const c = cells[k];
        if (c && same(c.d, d)) continue;
        c?.off?.();
        cells[k] = { d }; const off = f(); cells[k].off = typeof off === 'function' ? off : null;
      }
      return out;
    },
  };
}

/**
 * Bitta xodimning ochiq sahifasi. `app.d` — useData() qaytaradigan qiymat.
 * app.do(d => d.addSaleRow(...)) — tugma bosilgandek; keyin sahifa qayta chiziladi.
 */
export async function openApp({ clock = makeClock(), api = {}, user = { id: 1, name: 'Rahbar', role: 'admin' }, token = null, store = {} } = {}) {
  const code = await bundle(path.join(FRONT, 'context/DataContext.jsx'), { react: 'module.exports = React', '../api': 'export const api = __api', '../storage': 'export const sementStorage = __store' });
  const app = { said: [], answer: true, d: null, clock };
  let dirty = false, rendering = false, comp;
  const say = (t) => { app.said.push(String(t)); };
  const kv = new Map(Object.entries({ current_user: JSON.stringify(user), ...store }));
  const __store = { getItem: k => (kv.has(k) ? kv.get(k) : null), setItem: (k, v) => { kv.set(k, v); }, removeItem: k => { kv.delete(k); } };
  const none = () => Promise.resolve([]);
  const __api = { getToken: () => token, setToken: (t) => { token = t; }, getBotOrders: none, clearBotOrders: none, getTgContacts: () => Promise.resolve({ contacts: [] }), notifySale: none, notify: none, ...api };
  const r = makeReact(() => { dirty = true; if (!rendering) draw(); });
  let holding = false;
  function draw() {
    if (holding) return;
    rendering = true;
    for (let n = 0; dirty; n++) {
      if (n > 200) throw new Error('Sahifa cheksiz qayta chizilyapti');
      dirty = false;
      app.d = r.run(comp).props.value;
    }
    rendering = false;
  }
  const listen = { addEventListener() {}, removeEventListener() {} };
  const document = { visibilityState: 'visible', ...listen };
  const window = { confirm: (t) => { say(t); return typeof app.answer === 'function' ? app.answer(t) : app.answer; }, location: { reload() { app.reloaded = true; } }, ...listen };
  const M = new Function('React', '__api', '__store', 'Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'window', 'document', 'alert', 'console', `${code}\nreturn M;`)(
    r.React, __api, __store, clock.Date, clock.setTimeout, clock.setInterval, clock.clear, clock.clear, window, document, say, { ...console, warn() {} });
  comp = () => M.DataProvider({ children: null });
  dirty = true; draw();
  /** Bitta bosish: ichidagi hamma o'zgarish birga chiziladi (React ham shunday qiladi) */
  app.do = (fn) => { holding = true; let res; try { res = fn(app.d); } finally { holding = false; } if (dirty) draw(); return res; };
  app.document = document;
  app.store = kv; // sahifa yopilib qayta ochilsa: openApp({ store: Object.fromEntries(app.store) })
  return app;
}

// ── Soxta server: controllers/state.ts ning o'zi, baza o'rniga xotira ────────
export async function makeServer({ clock, state = {} }) {
  const code = await bundle(path.join(BACK, 'controllers/state.ts'), {
    '../store': 'module.exports = __store', bcrypt: 'module.exports = { hash: async p => "$2" + p }', util: 'exports.promisify = f => f', zlib: 'module.exports = { gunzip: null }', '../middleware/sementAuth': '',
  });
  const lib = await bundle(path.join(BACK, 'lib/statePatch.ts'), {});
  const audit = await bundle(path.join(BACK, 'lib/audit.ts'), {});
  const load = (c, ...a) => new Function('Date', '__store', `${c}\nreturn M;`)(clock.Date, ...a);
  const P = load(lib), A = load(audit);
  const db = { slug: 't', name: 'T', state: structuredClone(state), version: clock.now(), disabled: false, rowsAt: 0 };
  const srv = { db, log: [], online: true, dropReply: false };
  const copy = (x) => structuredClone(x);
  const store = {
    getAccount: async () => copy(db), getFullState: async () => copy(db), getVersion: async () => ({ version: db.version, disabled: false }), ensureRows: async () => {}, deltaSince: async () => null, readAudit: async () => srv.log,
    mutateState: async (_s, fn) => {
      const row = copy(db), res = await fn(row);
      if ('abort' in res) return { abort: res.abort };
      const version = Math.max(clock.now(), row.version + 1);
      const next = { ...res.next, __log: P.pushLog(row.state.__log, row.version, version, P.touchedBetween(row.state, res.next)) };
      srv.log.push(...A.diffState(row.state, next, res.auditUser));
      db.state = copy(next); db.version = version;
      return { version, extra: res.extra, next };
    },
  };
  const C = load(code, store);
  const call = async (fn, user, body) => {
    if (!srv.online) throw new Error('aloqa yo\'q');
    let code = 200, out;
    const res = { status(s) { code = s; return res; }, json(j) { out = j; } };
    await fn({ sementUser: { account: 't', ...user }, body: copy(body), query: {} }, res);
    if (srv.dropReply) throw new Error('javob yo\'qoldi');
    if (code !== 200) { if (out.reload) return { ok: false, reload: true }; throw new Error(out.error); }
    return copy(out);
  };
  srv.apiFor = (user) => ({ getState: () => call(C.getState, user), patchState: (base, changes) => call(C.patchState, user, { base, changes }) });
  srv.audit = A;
  return srv;
}
