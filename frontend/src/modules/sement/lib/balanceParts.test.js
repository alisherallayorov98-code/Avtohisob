import test from 'node:test';
import assert from 'node:assert/strict';
import { buildParts, gapOf } from './balanceParts.js';

test("naqd: qismlar yig'indisi jamiga teng, farq bo'lsa ko'rinadi", () => {
  const d = { cashOpening: { amount: 100 }, cashRows: [{ amount: 50 }, { amount: -20 }], incomeRows: [{ amount: 10 }], expenseRows: [{ amount: 5 }], soldRows: [{ tons: 2, pricePerTon: 10 }], totalCashBalance: 155 };
  assert.equal(gapOf(buildParts('naqd', d)), null);
  assert.equal(gapOf(buildParts('naqd', { ...d, totalCashBalance: 165 })).diff, 10);
});
test('sement: tekshirilmagan yuk kirmaydi, kilolab qism alohida', () => {
  const d = { cementOpening: { tons: 40 }, recvRows: [{ id: 1, tons: 30 }, { id: 2, tons: 30, pending: true }], salesRows: [{ tons: 12 }], skladRows: [{ type: 'kirim', sourceId: 1, kg: 5000 }], totalCementBalance: 53, totalSkladKg: 4500 };
  const b = buildParts('cement', d);
  assert.equal(gapOf(b), null); assert.equal(b.total, 57.5);
});
test("qarz: bitta mijoz ikki xil yozilsa ham bitta qator, noma'lum tur null", () => {
  const b = buildParts('debt', { totalDebts: 7, debtRows: [{ customer: 'Ali aka', amount: 5 }, { customer: 'ali  aka', amount: 4, paid: 2 }] });
  assert.deepEqual(b.customList, [['Ali aka', 7]]);
  assert.equal(buildParts('x', {}), null);
});
