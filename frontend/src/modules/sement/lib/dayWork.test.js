import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceOn, flowsOf, moneyOn, workLog } from './dayWork.js';

const T = 1.7e12;
const d = {
  cashOpening: { amount: 1000 }, bankOpening: { amount: 500 }, clickOpening: { amount: 0 },
  cashRows: [
    { id: T + 1, date: '01.12.2026', amount: 200, auto: true, sourceType: 'sale', sourceId: 11 },
    { id: T + 2, date: '02.12.2026', amount: -50, desc: 'Tushlik', worker: 'Sardor' },
    { id: T + 3, date: '02.12.2026', amount: -300, transfer: true, transferId: 5, desc: '↔️ Naqd → Bank' },
    { id: T + 4, date: '02.12.2026', amount: 40, auto: true, sourceType: 'sklad_sale', sourceId: 31 },
  ],
  bankRows: [{ id: T + 5, date: '02.12.2026', amount: 300, transfer: true, transferId: 5, desc: '↔️ Naqd → Bank' }],
  clickRows: [{ id: T + 6, date: '03.12.2026', amount: 70, desc: 'Ali berdi' }],
  incomeRows: [], expenseRows: [], bankIncomeRows: [], bankExpenseRows: [], clickIncomeRows: [], clickExpenseRows: [],
  soldRows: [{ id: 21, date: '01.12.2026', tons: 2, pricePerTon: 10, customer: 'Eski' }, { id: 22, date: '01.12.2026', tons: 9, pricePerTon: 10, paymentChannel: 'nasiya', customer: 'Qarzdor' }],
  salesRows: [{ id: 11, date: '01.12.2026', tons: 4, pricePerTon: 50, paymentChannel: 'naqd', customer: 'Ali', worker: 'Sardor' }],
  recvRows: [{ id: 41, date: '02.12.2026', tons: 30, pricePerTon: 5, source: 'Qizilqum', pending: true }],
  skladRows: [{ id: 30, type: 'kirim', kg: 1000, date: '01.12.2026' }, { id: 31, type: 'chiqim', kg: -80, amount: 40, channel: 'naqd', customer: 'Usta', date: '02.12.2026' }],
};

test('kun oxiridagi pul: keyingi kunlar qo\'shilmaydi, turi yozilmagan eski sotuv naqd', () => {
  assert.deepEqual(balanceOn(d, '01.12.2026'), { naqd: 1220, bank: 500, click: 0, jami: 1720 });
  assert.deepEqual(balanceOn(d, '02.12.2026'), { naqd: 910, bank: 800, click: 0, jami: 1710 });
  assert.equal(balanceOn(d, '30.12.2026').jami, 1780);
});

test("ko'chirish ro'yxatda bor, keldi/ketdiga qo'shilmaydi", () => {
  const m = moneyOn('02.12.2026', flowsOf(d));
  assert.deepEqual([m.list.length, m.keldi, m.ketdi], [4, 40, 50]);
});

test('sanasi buzuq yozuv ham qoldiqda turadi', () => {
  assert.equal(balanceOn({ ...d, clickRows: [{ id: 1, date: 'xato', amount: 5 }] }, '01.12.2026').click, 5);
});

test("kunlik ish: sotuv puli ikki marta chiqmaydi, kilolab sotuv ham bor", () => {
  const l = workLog(d);
  const of = (date) => l.filter(r => r.date === date).map(r => r.kind).sort();
  assert.deepEqual(of('01.12.2026'), ['sale', 'sale', 'sale']);
  assert.deepEqual(of('02.12.2026'), ['out', 'recv', 'sale']);
  assert.equal(l.find(r => r.what === 'Kilolab sotdi').tons, 0.08);
  assert.equal(l.find(r => r.kind === 'recv').what, 'Zavod yuki (tasdiqlanmagan)');
});
