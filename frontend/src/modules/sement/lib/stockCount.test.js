import test from 'node:test';
import assert from 'node:assert/strict';
import { diffNow, fixSum, isExact, lastCounts, openCounts, reasonOf } from './stockCount.js';

const at = (d, h = 10) => new Date(2026, 11, d, h).getTime();
const ds = (d) => `${String(d).padStart(2, '0')}.12.2026`;
const whOf = (r) => r.warehouseId || 'main';
const count = (o = {}) => ({ id: at(20), createdAt: at(20), place: 'wh:main', name: 'Asosiy', book: 100, actual: 95, fixTons: null, ...o });

test("kechikib yozilgan sotuv farqni kichraytiradi, sanashdan keyingi oddiy sotuv esa yo'q", () => {
  const r = count();
  assert.equal(diffNow(r, {}, whOf), -5);
  assert.equal(diffNow(r, { salesRows: [{ id: 1, createdAt: at(21), date: ds(18), tons: 5 }] }, whOf), 0);
  assert.equal(diffNow(r, { salesRows: [{ id: 1, createdAt: at(21), date: ds(21), tons: 5 }] }, whOf), -5);
  assert.equal(diffNow(r, { salesRows: [{ id: 1, createdAt: at(21), date: ds(18), tons: 5, warehouseId: 'w2' }] }, whOf), -5);
});
test("sanash paytida tasdiqlanmagan yuk keyin tasdiqlansa, ortiqcha o'zi yopiladi", () => {
  const r = count({ actual: 130, pend: [7] }), load = { id: 7, createdAt: at(19), date: ds(19), tons: 30, pending: true };
  assert.equal(diffNow(r, { recvRows: [load] }, whOf), 30);
  assert.match(reasonOf(r, 30, { recvRows: [load] }, whOf).text, /tasdiqlanmagan/);
  assert.equal(diffNow(r, { recvRows: [{ ...load, pending: false }] }, whOf), 0);
});
test('kilolab joy: faqat shu turdagi kg', () => {
  const r = count({ place: 'kg:450', book: 2, actual: 1.5 });
  assert.equal(diffNow(r, { skladRows: [{ createdAt: at(21), date: ds(19), type: 'chiqim', kg: -300, cementType: '450' }, { createdAt: at(21), date: ds(19), type: 'chiqim', kg: -900, cementType: '550' }] }, whOf), -0.2);
});
test("faqat oxirgi sanash e'tibor talab qiladi, to'g'rilangani chiqmaydi", () => {
  const old = count(), last = count({ id: 2, createdAt: at(22), actual: 100 });
  assert.equal(lastCounts([last, old]).get('wh:main').id, 2);
  assert.equal(openCounts({ countRows: [old, last] }, whOf).length, 0);
  assert.equal(openCounts({ countRows: [old] }, whOf).length, 1);
  assert.equal(openCounts({ countRows: [{ ...old, fixTons: -5 }] }, whOf).length, 0);
});
test("to'g'rilagandan keyin yozilmay qolgan sotuv kiritilsa, qayta to'g'rilash so'raladi", () => {
  const [x] = openCounts({ countRows: [count({ fixTons: -5 })], salesRows: [{ id: 1, createdAt: at(21), date: ds(18), tons: 5 }] }, whOf);
  assert.deepEqual([x.diff, x.total, x.redo], [5, 0, true]);
});
test("to'g'rilash yig'indisi va bitta qop chegarasi", () => {
  assert.equal(fixSum([count({ fixTons: -5 }), count({ fixTons: 2, place: 'wh:w2' }), count()], p => p === 'wh:main'), -5);
  assert.equal(isExact(0.05), true); assert.equal(isExact(-0.06), false);
});
