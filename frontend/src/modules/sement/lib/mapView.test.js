import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapCustomers, periodStart, placeOf, radiusOf, toneOf } from './mapView.js';

const now = new Date(2026, 11, 22, 12); // seshanba
const data = {
  customers: [{ id: 1, name: 'Anvar', lat: 41.3, lon: 69.2, monitored: true }, { id: 2, name: 'Baraka', lat: '41.1', lon: '69.1' }, { id: 3, name: "Joysiz" }],
  salesRows: [{ id: 11, createdAt: new Date(2026, 11, 22, 9).getTime(), customer: 'anvar ', tons: 5, pricePerTon: 700, date: '22.12.2026' }, { id: 12, customerId: 2, customer: 'Eski nom', tons: 8, pricePerTon: 700, date: '01.11.2026' }],
  skladRows: [{ id: 13, customer: 'Anvar', type: 'chiqim', kg: -500, pricePerKg: 1, date: '21.12.2026' }],
  debtRows: [{ id: 14, customer: 'Baraka', amount: 100, paid: 40 }],
};

test('faqat joyi borlar chiqadi, joy matn bo\'lsa ham ishlaydi', () => {
  const l = mapCustomers(data, { now });
  assert.deepEqual(l.map(m => m.c.id), [1, 2]);
  assert.equal(l[1].loc.lat, 41.1); assert.equal(l[1].debt, 60);
});
test('davr: kilolab savdo ham, boshqacha yozilgan ism ham hisobga kiradi', () => {
  const t = (period) => mapCustomers(data, { period, now }).map(m => m.periodTons);
  assert.deepEqual(t('today'), [5, 0]); assert.deepEqual(t('week'), [5.5, 0]); assert.deepEqual(t('all'), [5.5, 8]);
});
test('davr boshi', () => {
  assert.equal(new Date(periodStart('week', now)).getDate(), 21);
  assert.equal(new Date(periodStart('month', now)).getDate(), 1);
  assert.equal(periodStart('all', now), 0);
});
test('rang', () => {
  const [a, b] = mapCustomers(data, { now, period: 'today' });
  assert.equal(toneOf(a, 'debt'), 'ok'); assert.equal(toneOf(b, 'debt'), 'bad');
  assert.equal(toneOf(b, 'period'), 'off'); assert.equal(toneOf(b, 'status'), 'plain'); assert.equal(toneOf(a, 'status'), 'ok');
});
test('joy: nol ham joy, bo\'sh — telefon bo\'yicha', () => {
  assert.deepEqual(placeOf({ lat: 0, lon: 0 }), { lat: 0, lon: 0 });
  assert.equal(placeOf({ lat: null, lon: null }), null);
  assert.deepEqual(placeOf({ lat: '', phone: '1' }, () => ({ lat: 1, lon: 2 })), { lat: 1, lon: 2 });
});
test('nuqta kattaligi chegarada', () => { assert.equal(radiusOf(0), 8); assert.equal(radiusOf(1e6), 24); assert.equal(radiusOf(NaN), 8); });
