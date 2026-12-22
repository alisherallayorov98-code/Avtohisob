import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_ITEMS, canOpen, pageExists } from '../menu.ts';

const routes = [...readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').matchAll(/<Route path="([^"]+)"/g)].map(m => m[1]);

test("App.jsx dagi har bir sahifaning ruxsati yozilgan va rahbar hammasini ochadi", () => {
  assert.ok(routes.length > 25);
  routes.forEach(p => { assert.ok(pageExists(p), p); assert.ok(canOpen(p, 'admin'), p); });
  ALL_ITEMS.forEach(i => assert.ok(routes.includes(i.path), i.path));
});
test('xodimlar faqat o\'z sahifalarini ochadi', () => {
  const only = (role) => routes.filter(p => canOpen(p, role)).sort().join(' ');
  assert.equal(only('omborchi'), '/ /birja /distribution /egasiz /gen_info /login /map /recv_tons /sanash');
  assert.equal(only('sotuvchi'), '/ /advances /customers /day_balance /debts /distribution /egasiz /gen_info /income_bank /income_click /kassir /login /map /monitoring /sold_tons /tiketlar');
  assert.equal(only('kassir'), only('sotuvchi'));
  assert.equal(only("noma'lum"), '/ /login');
});
test("manzilni boshqacha yozib aylanib o'tib bo'lmaydi", () => {
  ['/settings/', '/settings?tab=opening', '/Settings', '//settings', '/settings/x'].forEach(p => assert.equal(canOpen(p, 'sotuvchi'), false, p));
  assert.equal(canOpen('/kassir/?tab=kirim', 'sotuvchi'), true);
});
