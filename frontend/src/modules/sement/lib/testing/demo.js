// Namuna korxona: haqiqiy dastur kodi (host.js) bilan 45 kunlik savdo "yoziladi" — hamma bo'limda bir-biriga bog'langan yozuv bo'ladi.
// Natija: backend/src/modules/sement/lib/demoState.json (yangi tashkilot "namuna ma'lumot bilan" ochilganda ishlatiladi).
// Ishga tushirish: cd frontend && node src/modules/sement/lib/testing/demo.js
// Hamma ism, telefon va zavod nomi O'YLAB TOPILGAN. Haqiqiy mijoz ma'lumoti bu yerga yozilmasin.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeClock, openApp, makeServer } from './host.js';
import { measure, problems } from './check.js';

let seed = 20261223;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const between = (a, b, step = 1) => a + Math.floor(rnd() * ((b - a) / step + 1)) * step;
const pick = (a) => a[Math.floor(rnd() * a.length)];

const DAYS = 45, HOUR = 3600e3;
const clock = makeClock('2026-11-09T07:30:00');
const staff = { admin: { id: 1, name: 'Rahbar', role: 'admin' }, sardor: { id: 2, name: 'Sardor', role: 'sotuvchi' }, nodira: { id: 3, name: 'Nodira', role: 'kassir' }, jasur: { id: 4, name: 'Jasur', role: 'omborchi' } };
const audit = [], { audit: A } = await makeServer({ clock });
const state = (app) => Object.fromEntries([...app.store].filter(([k]) => k !== 'current_user').map(([k, v]) => [k, JSON.parse(v)]));
let app = await openApp({ clock, user: staff.admin }), me = staff.admin, base = state(app);
const D = clock.Date, today = () => new D().toLocaleDateString('ru-RU');
/** Shu xodim bo'lib kirish; oldingisi yozgani jurnalga tushadi */
const as = async (who) => {
  const now = state(app), D0 = Date.now;
  Date.now = clock.now; audit.push(...A.diffState(base, now, { sub: me.id, name: me.name, role: me.role }));
  Date.now = D0; base = now; me = staff[who];
  app = await openApp({ clock, user: me, store: Object.fromEntries([...app.store].filter(([k]) => k !== 'current_user')) });
};
const go = async (f, min = 7) => {
  await clock.tick(min * 60e3 + between(0, 50) * 1000); const said = app.said.length; const r = app.do(f);
  if (app.said.length > said) throw new Error(`${today()}: ${app.said.slice(said).join(' | ')}`);
  return r;
};

// ── Korxona ──────────────────────────────────────────────────────────────────
const FACT = [['Tog\' sement zavodi', 610000], ['Cho\'l sement zavodi', 595000], ['Vodiy sement', 640000]];
const TYPES = [['450 Qoplik', '32.5 qopli', 0], ['450 Rasipnoy', '32.5 rasipnoy', -25000], ['550 Qoplik', '42.5 qopli', 55000]];
const PLACES = ['Yunusobod', 'Chilonzor', 'Sergeli', 'Zangiota', 'Qibray', 'Chirchiq', 'Yangiyo\'l', 'Olmaliq', 'Angren', 'Bekobod', 'Parkent', 'Bo\'ka'];
const SPOT = [[41.366, 69.289], [41.275, 69.204], [41.222, 69.222], [41.199, 69.151], [41.39, 69.465], [41.469, 69.582], [41.112, 69.047], [40.845, 69.6], [41.017, 70.143], [40.221, 69.269], [41.294, 69.676], [40.811, 69.195]];
const NAMES = ['Akmal aka', 'Bobur qurilish', 'Davron beton', 'Eldor aka', 'Farhod g\'isht', 'G\'ayrat do\'kon', 'Hamid usta', 'Ilhom blok', 'Jamshid stroy', 'Komil aka', 'Laziz do\'kon', 'Murod beton', 'Nodir aka', 'Otabek qurilish', 'Po\'lat usta', 'Rustam plita', 'Sanjar aka', 'Temur blok', 'Umid do\'kon', 'Vohid aka', 'Xurshid beton', 'Yusuf usta', 'Zafar qurilish', 'Shuhrat aka'];
// tez — olgan kuni to'laydi, o'rta — bir haftada, sekin — kech va chala, avans — oldindan beradi
const KIND = NAMES.map((_, i) => ['tez', "o'rta", "o'rta", 'avans', "o'rta", 'sekin'][i % 6]);
const GONE = new Set([9, 19]), GROUP = 'Ishxona xarajatlari';
const plate = (i) => `01 ${100 + (i * 37) % 900} ${'ABCDEFH'[i % 7]}${'KLMNOPR'[(i * 3) % 7]}A`;

await go(d => d.updateAppSettings({ appName: 'Namuna Sement', companyPhone: '+998 90 000 00 00', companyAddress: 'Toshkent, namuna ko\'chasi 1' }));
await go(d => d.setCashOpening({ date: today(), amount: 85e6 }));
await go(d => d.setBankOpening({ date: today(), amount: 900e6 }));
await go(d => d.setClickOpening({ date: today(), amount: 12e6 }));
await go(d => d.setCementOpening({ date: today(), tons: 60 }));
await go(d => d.addWarehouse('Sergeli ombori'), 1);
for (const [i, [name]] of FACT.entries()) await go(d => d.addSupplier({ name, phone: `+998 71 000 00 0${i + 1}`, note: '' }), 1);
for (const [i, name] of NAMES.entries()) {
  const c = await go(d => d.addCustomer({ name, address: PLACES[i % 12], phone: i === 5 ? '' : `+998 90 000 01 ${String(i + 10)}`, note: '' }), 1);
  if (i % 5 !== 4) await go(d => d.updateCustomer(c.id, { lat: SPOT[i % 12][0] + (rnd() - 0.5) / 40, lon: SPOT[i % 12][1] + (rnd() - 0.5) / 40 }), 0);
  if (i % 4 === 1) await go(d => d.setMonitor(c.id, true, 7), 0);
}
for (const [n, s, p, r] of [['Sardor', 5e6, 'Sotuvchi', 'sotuvchi'], ['Nodira', 4.5e6, 'Kassir', 'kassir'], ['Jasur', 4e6, 'Omborchi', 'omborchi'], ['Botir', 3.5e6, 'Yuk tushiruvchi', 'omborchi'], ['Anvar', 3.5e6, 'Yuk tushiruvchi', 'omborchi']]) await go(d => d.addWorker(n, s, { position: p, role: r, phone: '+998 90 000 02 0' + n.length }), 1);
for (const [i, n] of ['Karim haydovchi', 'Olim haydovchi', 'Salim haydovchi'].entries()) await go(d => d.addDriver(n, plate(i), `+998 90 000 03 0${i + 1}`, d.driverTariffs[0]?.id || null), 1);

// ── Kunlik ish ───────────────────────────────────────────────────────────────
const TICKETS = [], due = [];
const newTicket = async (f) => {
  const no = `T-${2100 + TICKETS.length}`, t = pick(TYPES), total = pick([300, 400, 500]);
  const price = FACT[f][1] + t[2];
  TICKETS.push({ no, f, t, left: total, price });
  await go(d => d.importBirjaRows([{ ticket: no, date: today(), marka: t[1], tons: total, price, summa: total * price }]));
  await go(d => d.addTicket(no, t[1], total), 1);
};
const bal = (c) => app.d.debtRows.filter(r => r.customer === c).reduce((s, r) => s + r.amount - r.paid, 0);
const adv = (c) => app.d.advanceRows.filter(r => r.customer === c).reduce((s, r) => s + r.amount - r.used, 0);
const take = async (c, amount, ch) => {
  const res = await go(d => { const x = d.payCustomerDebt(c, amount, ch, ''); if (x.applied === 0) d.addAdvanceRow(c, amount, '', ch); else if (x.leftover > 0) d.addAdvanceRow(c, x.leftover, 'ortiqcha', ch, { group: x.group }); return x; }, 4);
  return res;
};
const day0 = clock.now();
for (let day = 0; day < DAYS; day++) {
  // Oxirgi kun ertaroq boshlanadi: namuna ertalab ochilsa ham "bugun" bo'sh turmasin
  const lastDay = day === DAYS - 1, start = day0 - (day0 % 60e3) - 30 * 60e3 + day * 24 * HOUR + 30 * 60e3 - (lastDay ? 2.5 * HOUR : 0);
  if (clock.now() < start) await clock.tick(start - clock.now());
  const sunday = new D().getDay() === 0, trucks = lastDay ? 3 : sunday ? 2 : between(4, 6);
  // Rahbar: tiket oladi
  if (day % 6 === 0) { await as('admin'); for (const f of [0, 1, 2]) if (!TICKETS.some(t => t.f === f && t.left > 90)) await newTicket(f); }
  // Omborchi: zavoddan kelgan mashinalar
  await as('jasur');
  const came = [];
  for (let k = 0; k < trucks; k++) {
    const t = pick(TICKETS.filter(x => x.left > 32)), tons = between(240, 310) / 10, wh = app.d.warehouses[k === 3 ? 1 : 0].id;
    if (!t) break;
    t.left -= tons;
    const back = new D(clock.now() - between(3, 9) * HOUR), hh = (n) => String(n).padStart(2, '0');
    const r = await go(d => d.addRecvRow({ source: FACT[t.f][0], brand: t.t[1], vehicleNo: plate(day * 5 + k + 10), tons, pricePerTon: t.price, cementType: t.t[0], contractNo: t.no, warehouseId: wh, paymentChannel: 'bank', factoryTime: `${back.toLocaleDateString('ru-RU')} ${hh(back.getHours())}:${hh(back.getMinutes())}` }), 6);
    came.push({ r, t, wh });
  }
  // Har kuni bittasi omborga tushadi, qolgani to'g'ri mijozga ketadi
  const store = came.length > 2 && day % 2 === 0 ? came.pop() : null;
  if (store) {
    await go(d => d.updateRecvRow(store.r.id, { toStock: { at: clock.now(), by: me.name, tons: store.r.tons } }));
    if (store.t.t[0].includes('Qoplik') && day % 4 === 0) await go(d => d.addSkladKirim(store.r.id, 4000, '', store.r.cementType));
  }
  // Sotuvchi: yuklarni mijozlarga yozadi
  await as('sardor');
  const lost = day === DAYS - 3 || day === DAYS - 2 ? came.pop() : null; // "Egasiz yuklar"da ko'rinib tursin
  void lost;
  const sell = async (x, tons, price) => {
    let i; do i = between(0, NAMES.length - 1); while (GONE.has(i) && day > 18);
    const c = NAMES[i], kind = KIND[i], ch = kind === 'tez' ? pick(['naqd', 'naqd', 'click']) : adv(c) > 0 ? 'avans' : 'nasiya';
    if (ch === 'click' && tons * price > 12e6) return void await sell2(x, tons, price, c, 'bank');
    await sell2(x, tons, price, c, ch);
    if (kind !== 'tez' && kind !== 'avans') due.push({ c, day: day + (kind === 'sekin' ? between(12, 30) : between(2, 8)), part: kind === 'sekin' ? 0.5 : 1 });
  };
  const sell2 = (x, tons, price, customer, paymentChannel) => go(d => d.addSaleRow({ customer, tons, pricePerTon: price, paymentChannel, ...(x.r ? { recvId: x.r.id, vehicleNo: x.r.vehicleNo, contractNo: x.r.contractNo, factoryTime: x.r.factoryTime } : {}), warehouseId: x.wh, cementType: x.type || x.r.cementType, note: '' }), 5);
  for (const x of came) {
    const price = Math.round((x.t.price + between(35000, 65000, 5000)) / 5000) * 5000, half = Math.round(x.r.tons * 5) / 10;
    if (rnd() < 0.3) { await sell(x, half, price); await sell(x, Math.round((x.r.tons - half) * 10) / 10, price + 5000); }
    else await sell(x, x.r.tons, price);
  }
  // Ombordan sotuv
  const wh = app.d.cementByWarehouse.find(w => w.balance > 22), type = wh && TYPES.find(t => (app.d.cementBalanceByType[t[0]] || 0) > 22);
  if (type && day % 2 && !lastDay) await sell({ wh: wh.id, type: type[0] }, between(5, 12), 670000 + type[2]);
  // Kassir: pul oladi, kilolab sotadi, xarajat yozadi
  await as('nodira');
  for (const x of due.filter(q => q.day <= day)) {
    due.splice(due.indexOf(x), 1);
    const owe = bal(x.c); if (owe < 1e5) continue;
    const sum = x.part === 1 ? owe : Math.round(owe * x.part / 1e6) * 1e6 || owe;
    await take(x.c, rnd() < 0.15 && x.part === 1 ? Math.ceil(owe / 1e6) * 1e6 : sum, sum > 25e6 ? 'bank' : pick(['naqd', 'naqd', 'click', 'bank']));
  }
  if (day % 5 === 2) await take(NAMES[pick([3, 15, 21])], between(20, 45) * 1e6, pick(['bank', 'naqd']));
  for (const [t, kg] of Object.entries(app.d.skladKgByType)) if (kg > 700 && rnd() < 0.8) await go(d => d.addSkladSotuv({ customer: pick(['Hamid usta', 'Po\'lat usta', 'Yusuf usta', 'G\'ayrat do\'kon']), kg: between(2, 12) * 50, pricePerKg: 800, channel: pick(['naqd', 'naqd', 'click', 'nasiya']), cementType: t, note: '' }));
  const spend = (type, sum, note = '') => go(d => d.addCashRow(-sum, note ? `${type} — ${note}` : type, today(), GROUP, { expenseType: type }), 3);
  if (!sunday && !lastDay) await spend('Ovqatlanish', between(180, 320, 10) * 1000);
  if (day % 3 === 1) await spend('Yoqilg\'i', between(400, 900, 50) * 1000, 'yuk mashinasiga');
  if (day % 9 === 4) await spend('Remont', between(600, 2400, 100) * 1000, 'yuklagich tuzatildi');
  // Haydovchilar
  await as('admin');
  if (!sunday) for (const v of [0, 1].map(k => app.d.drivers[(day + k) % 3])) await go(d => d.addDriverTrip(v.id, pick(PLACES), between(300, 800, 50) * 1000), 2);
  if (day % 7 === 5) for (const v of app.d.drivers) await go(d => d.addDriverTrip(v.id, 'Hisob-kitob', between(1500, 2500, 100) * 1000, true, '', 'naqd'), 2);
  // Zavodlarga to'lov, pul ko'chirish, oylik, ijara
  if (app.d.totalClickBalance > 25e6) await go(d => { const x = 20e6, k = { transfer: true, transferId: `tr${clock.now()}` }; d.addClickRow(-x, '↔️ Click → Bank', today(), '', k); d.addBankRow(x, '↔️ Click → Bank', today(), '', k); });
  if (app.d.totalCashBalance > 120e6) await go(d => { const x = Math.floor((d.totalCashBalance - 40e6) / 10e6) * 10e6, k = { transfer: true, transferId: `tr${clock.now()}` }; d.addCashRow(-x, '↔️ Naqd → Bank', today(), '', k); d.addBankRow(x, '↔️ Naqd → Bank', today(), '', k); });
  if (day % 3 === 2 || day === DAYS - 2) for (const [f] of FACT) {
    const owe = app.d.supplierDebtOf(f), can = app.d.totalBankBalance - 60e6, sum = Math.floor(Math.min(owe * 0.7, can / 2) / 1e6) * 1e6;
    if (sum > 5e6) await go(d => d.paySupplier(f, sum, 'bank', ''), 3);
  }
  if (day % 30 === 24) for (const w of app.d.workers) await go(d => d.payWorker(w.id, w.salary * (w.name === 'Anvar' ? 0.5 : 0.8), '', 'naqd'), 2);
  if (day === 22) await go(d => d.addBankRow(-9e6, 'Ijara — ombor uchun', today(), GROUP, { expenseType: 'Ijara' }));
  // Ombor sanash: birinchisi to'g'rilangan, oxirgisi rahbarni kutyapti
  if (day === 20 || day === DAYS - 2) {
    const w = app.d.warehouses[0], book = app.d.cementByWarehouse[0].balance;
    await as('jasur'); const c = await go(d => d.addCountRow({ place: `wh:${w.id}`, name: w.name, actual: Math.round((book - (day === 20 ? 0.4 : 1.6)) * 10) / 10, note: '' }));
    await as('admin'); if (day === 20) await go(d => d.fixCountRow(c.id, Math.round((c.actual - c.book) * 1000) / 1000));
  }
  // Bir marta: noto'g'ri yozilgan pul bekor qilingan, narx tuzatilgan (Nazorat bo'limi uchun)
  if (day === 40) { const s = app.d.salesRows.find(r => r.date === today() && r.paymentChannel === 'nasiya'); if (s) await go(d => d.fixSalePrice(s.id, s.pricePerTon - 10000)); }
  if (lastDay) {
    await go(d => d.importRecvRows([26.4, 28.1].map((tons, k) => ({ source: FACT[k][0], brand: TYPES[0][1], vehicleNo: plate(900 + k), tons, pricePerTon: FACT[k][1], cementType: TYPES[0][0], contractNo: TICKETS.at(-1 - k).no, factoryTime: `${today()} 05:3${k}` }))));
    await go(d => d.importOborotka([{ date: today(), orgName: 'NAMUNA QURILISH MCHJ', amount: 18e6, type: 'kirim', naznachenie: 'Sement uchun to\'lov' }, { date: today(), orgName: 'NAMUNA ELEKTR TARMOQ', amount: 1.2e6, type: 'chiqim', naznachenie: 'Elektr uchun to\'lov' }]));
  }
}
await as('admin');

// ── Tekshiruv va yozish ──────────────────────────────────────────────────────
const bad = problems(app.d, clock.now()); if (bad.length) throw new Error(bad.join('\n'));
const m = measure(app.d); for (const k of Object.keys(m)) if (/^(naqd|bank|click|sement|kilo|ombor|tur)/.test(k) && m[k] < 0) throw new Error(`manfiy: ${k} ${m[k]}`);
const out = { last: clock.now(), state: state(app), audit: audit.slice(-400) };
for (const w of out.state.workers) delete w.linkCode; // har tashkilotga yangisi beriladi
for (const c of out.state.customers) delete c.linkCode;
const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../../backend/src/modules/sement/lib/demoState.json');
fs.writeFileSync(file, JSON.stringify(out) + '\n');
console.log('yozildi', Math.round(fs.statSync(file).size / 1024), 'KB', Object.fromEntries(Object.entries(out.state).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])));
console.log(m);
