import test from 'node:test';
import assert from 'node:assert/strict';
import { searchAll } from './search.js';

const d = {
  customers: [{ id: 1, name: "O'ktam usta", phone: '+998901112233' }, { id: 2, name: 'Baraka savdo', phone: '' }],
  debtRows: [{ customerId: 1, customer: 'eski nom', amount: 5600000, paid: 600000, date: '01.12.2026' }, { customer: 'baraka  savdo', amount: 100, paid: 200 }],
  salesRows: [{ customerId: 2, customer: 'Baraka savdo', tons: 12, pricePerTon: 700000, vehicleNo: '01 777 AAA', date: '02.12.2026' }],
  recvRows: [{ id: 9, vehicleNo: '01 777 AAA', source: 'Qizilqum' }, { id: 10, vehicleNo: '60 123 BBB', source: 'Ohangaron' }],
};
const names = (q) => searchAll(d, q).customers.map(c => c.name);

test('ism, apostrof turi va telefon probel bilan', () => {
  assert.deepEqual(names('o‘ktam'), ["O'ktam usta"]);
  assert.deepEqual(names('90 111 22'), ["O'ktam usta"]);
});
test("summa probel bilan, qarz id bo'yicha egasiga yoziladi", () => {
  const c = searchAll(d, '5 600 000').customers;
  assert.equal(c.length, 1); assert.equal(c[0].name, "O'ktam usta"); assert.equal(c[0].debt, 5000000); assert.match(c[0].why, /qarz summasi, 01\.12\.2026/);
});
test("mashina raqami probelsiz ham topiladi: mijoz ham, kelgan yuk ham", () => {
  const r = searchAll(d, '01777aaa');
  assert.deepEqual(r.customers.map(c => c.name), ['Baraka savdo']); assert.deepEqual(r.trucks.map(t => t.id), [9]);
});
test("qisqa raqam hamma summani chiqarmaydi, tonna aynan", () => {
  assert.equal(names('12').includes('Baraka savdo'), true); assert.deepEqual(names('56'), []);
});
test("bitta harfda qidirmaydi, bazada yo'q nom belgilanadi, ortiqcha to'lov qarzni kamaytirmaydi", () => {
  assert.equal(searchAll(d, 'b'), null);
  assert.equal(searchAll(d, 'baraka').customers[0].debt, 0);
  assert.equal(searchAll({ debtRows: [{ customer: 'Yangi odam', amount: 5 }] }, 'yangi').customers[0].inBase, false);
});
