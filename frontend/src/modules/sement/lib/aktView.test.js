import test from 'node:test';
import assert from 'node:assert/strict';
import { aktView } from './aktView.js';

const s = {
  sales: [{ id: 1, date: '02.12.2026', tons: 5, pricePerTon: 100 }, { id: 2, date: '15.11.2026', tons: 2, pricePerTon: 100 }],
  debts: [
    { id: 3, date: '01.12.2026', amount: 500, paid: 100, payments: [{ id: 9, date: '05.12.2026', amount: 100 }], createdAt: 1 },
    { id: 4, date: '20.11.2026', amount: 200, paid: 250, payments: [{ id: 8, date: '21.11.2026', amount: 250 }], createdAt: 2 },
  ],
  advs: [{ id: 5, date: '01.12.2026', amount: 300, used: 120 }],
};

test("sana bo'yicha eskidan yangiga, oy almashsa ham", () => {
  const a = aktView(s);
  assert.deepEqual(a.sales.map(r => r.id), [2, 1]);
  assert.deepEqual(a.debts.map(r => r.id), [4, 3]);
  assert.deepEqual(a.payments.map(r => r.id), [8, 9]);
});
test("ortiqcha to'lov boshqa qarzni yashirmaydi", () => {
  const a = aktView(s);
  assert.equal(a.debtLeft, 400);
  assert.equal(a.since, '01.12.2026');
  assert.equal(a.advLeft, 180);
  assert.equal(a.saleSum, 700);
});
test("bo'sh mijozda yiqilmaydi", () => {
  const a = aktView({ sales: [], debts: [] });
  assert.equal(a.debtLeft, 0); assert.equal(a.since, ''); assert.deepEqual(a.advs, []);
});
