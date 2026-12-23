import test from 'node:test';
import assert from 'node:assert/strict';
import { runRobot } from './rules.js';
import { QUESTIONS } from './answers.js';
import { profitOf } from './base.js';

const NOW = new Date(2026, 11, 22, 15).getTime();
const at = (n) => { const d = new Date(2026, 11, 22 - n, 10); return { date: d.toLocaleDateString('ru-RU'), createdAt: d.getTime() }; };
let id = 1000;
const sale = (n, name, tons, price, x = {}) => ({ id: ++id, ...at(n), customer: name, tons, pricePerTon: price, paymentChannel: 'naqd', ...x });
const recv = (n, tons, price, x = {}) => ({ id: ++id, ...at(n), source: 'Qizilqum', vehicleNo: `01A${id}`, tons, pricePerTon: price, ...x });
const debt = (n, name, amount, x = {}) => ({ id: ++id, ...at(n), customer: name, amount, paid: 0, payments: [], ...x });
const codes = (d, o) => runRobot(d, { now: NOW, ...o }).findings.map(f => f.code);
const get = (d, c, o) => runRobot(d, { now: NOW, ...o }).findings.find(f => f.code === c);
const people = ['Ali', 'Vali', 'Soli', 'Goli'].map((name, i) => ({ id: i + 1, name, phone: '901112233' }));

test("bo'sh va toza holatda robot jim", () => {
  assert.deepEqual(codes({}), []);
  const s = sale(1, 'Ali', 5, 700);
  assert.deepEqual(codes({ customers: people, recvRows: [recv(3, 30, 600, { toStock: { at: 1 } })], salesRows: [s], cashRows: [{ id: 1, auto: true, sourceType: 'sale', sourceId: s.id, amount: 3500, date: s.date, createdAt: s.createdAt }], totalCementBalance: 25 }), []);
});

test('zararga sotuv: aniq yuk narxi ustun, zarar summasi hisoblanadi', () => {
  const r1 = recv(9, 30, 600), r2 = recv(5, 30, 650);
  const f = get({ recvRows: [r1, r2], salesRows: [sale(2, 'Ali', 10, 640), sale(2, 'Vali', 10, 640, { recvId: r1.id })] }, 'sale-loss');
  assert.equal(f.items.length, 1);
  assert.equal(f.items[0].text, 'Ali');
  assert.equal(f.value, 100);
});

test("sotuvdan KEYIN kelgan qimmat yuk eski sotuvni zarar qilib ko'rsatmaydi", () => {
  assert.ok(!codes({ recvRows: [recv(10, 30, 600), recv(1, 30, 900)], salesRows: [sale(5, 'Ali', 10, 700)] }).includes('sale-loss'));
});

test('nol adashgan narx zarar emas, alohida topilma', () => {
  const c = codes({ recvRows: [recv(5, 30, 600000)], salesRows: [sale(2, 'Ali', 5, 70000), sale(2, 'Vali', 5, 7000000), sale(1, 'Soli', 1, 0)] });
  assert.ok(c.includes('sale-odd') && c.includes('sale-zero') && !c.includes('sale-loss'));
});

test("eski qarzdor yana qarzga olsa — bitta joyda, eng tepada; to'langan qarz chiqmaydi", () => {
  const d = { customers: people, debtRows: [debt(40, 'Ali', 500), debt(2, 'Ali', 300), debt(35, 'Vali', 100), debt(50, 'Soli', 100, { paid: 100, payments: [{ amount: 100 }] })] };
  const r = runRobot(d, { now: NOW });
  assert.equal(r.findings[0].code, 'debt-again');
  assert.equal(r.findings[0].items[0].value, 800);
  assert.deepEqual(r.findings.find(f => f.code === 'debt-old').items.map(i => i.text), ['Vali']);
});

test("yashirilgan narsa 30 kundan keyin qaytadi", () => {
  const d = { customers: people, debtRows: [debt(40, 'Ali', 500)] };
  const key = `debt-old|${get(d, 'debt-old').items[0].key}`;
  assert.equal(runRobot(d, { now: NOW, hidden: { [key]: NOW - 5 * 864e5 } }).hiddenCount, 1);
  assert.ok(!codes(d, { hidden: { [key]: NOW - 5 * 864e5 } }).includes('debt-old'));
  assert.ok(codes(d, { hidden: { [key]: NOW - 31 * 864e5 } }).includes('debt-old'));
});

test('takror sotuv: 3 daqiqada va bir yukdan', () => {
  const a = sale(1, 'Ali', 5, 700), b = { ...a, id: ++id, createdAt: a.createdAt + 60e3 };
  assert.ok(codes({ salesRows: [a, b] }).includes('sale-twice'));
  assert.ok(!codes({ salesRows: [{ ...a, recvId: 1 }, { ...b, recvId: 2 }] }).includes('sale-twice'));
  assert.ok(!codes({ salesRows: [a, { ...b, createdAt: a.createdAt + 36e5 }] }).includes('sale-twice'));
});

test("doimiy mijoz jim qolsa topiladi, ikki marta olgan mijoz emas", () => {
  const s = [60, 56, 52, 48].map(n => sale(n, 'Ali', 1, 700)).concat([60, 50].map(n => sale(n, 'Vali', 1, 700)));
  assert.deepEqual(get({ customers: people, salesRows: s }, 'customer-stopped').items.map(i => i.text), ['Ali']);
});

test('zavod: birjada olingan, kelmagan; izohsiz chiqim; jurnal', () => {
  const d = { birjaRows: [{ id: 1, ticket: 'A26001001', tons: 60, ...at(20) }], recvRows: [recv(15, 40, 600, { contractNo: 'A26001001' })],
    cashRows: [{ id: 1, ...at(2), amount: -500 }, { id: 2, ...at(2), amount: -500, desc: 'Ijara' }, { id: 3, ...at(2), amount: -900, transfer: true }], totalCashBalance: 1e9 };
  const e = [{ id: 7, ts: NOW - 864e5, userName: 'Sardor', label: 'Chiqim', flags: [{ severity: 'critical', text: 'eski kun' }] }, { id: 8, ts: NOW - 20 * 864e5, flags: [{ severity: 'critical', text: 'x' }] }];
  assert.match(get(d, 'birja-short').items[0].sub, /20 tonna yetishmaydi/);
  assert.equal(get(d, 'expense-bare').value, 500);
  assert.equal(get(d, 'journal', { entries: e }).items.length, 1);
});

test('foyda: tushum − kelish narxi; narxi noma\'lum sotuv alohida', () => {
  const p = profitOf({ recvRows: [recv(5, 30, 600)], salesRows: [sale(2, 'Ali', 10, 700), sale(9, 'Vali', 3, 700)] }, NOW - 20 * 864e5, NOW);
  assert.equal(p.profit, 1000);
  assert.equal(p.unknown, 1);
});

test("har bir savolga bo'sh bazada ham, ma'lumot bilan ham javob bor", () => {
  const full = { customers: people, recvRows: [recv(15, 30, 600)], salesRows: [sale(12, 'Ali', 5, 700), sale(2, 'Vali', 5, 700)], debtRows: [debt(12, 'Ali', 500)], totalCementBalance: 20, cashRows: [{ id: 5, ...at(1), amount: -200, expenseType: 'Ijara' }] };
  for (const q of QUESTIONS) for (const d of [{}, full]) {
    const a = q.a(d, NOW);
    assert.ok(a.say && !/NaN|undefined|Infinity/.test(JSON.stringify(a)), `${q.key}: ${JSON.stringify(a)}`);
  }
  assert.match(QUESTIONS[0].a(full, NOW).say, /800 so'm foyda/);
});

test("mijozga yozilmagan yuk — eng tepada, bugungisi hali emas", () => {
  const f = runRobot({ recvRows: [recv(2, 30, 600), recv(0, 30, 600)] }, { now: NOW }).findings[0];
  assert.equal(f.code, 'loads-lost');
  assert.deepEqual([f.items.length, f.value], [1, 18000]);
});
