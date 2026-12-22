import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMoney, showMoney } from './moneyText.js';
import { parseNum } from './parseNum.js';

test('minglar ajratib ko\'rsatiladi, holatda toza son qoladi', () => {
  assert.equal(showMoney('1000000'), '1 000 000');
  assert.equal(cleanMoney('1 000 000'), '1000000');
  assert.equal(showMoney(620000), '620 000');
  assert.equal(showMoney(''), '');
  assert.equal(showMoney('0'), '0');
});
test('kasr va manfiy qiymat buzilmaydi', () => {
  assert.equal(cleanMoney('1 378 756,50'), '1378756.50');
  assert.equal(showMoney('1378756.50'), '1 378 756,50');
  assert.equal(cleanMoney('-500 000'), '-500000');
  assert.equal(cleanMoney('12abc3'), '123');
});
test('ko\'rsatilgan matn qayta o\'qilganda o\'sha son chiqadi', () => {
  for (const n of [1, 999, 1000, 12500000, 99.5, 1378756.25]) assert.equal(parseNum(cleanMoney(showMoney(n))), n);
});
