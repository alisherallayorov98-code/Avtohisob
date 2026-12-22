import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordProblem, forgetPasswords } from './password.js';

test("oson parol o'tmaydi", () => {
  for (const p of ['', '1234', '111111', '123456', 'Sardor']) assert.ok(passwordProblem(p, 'sardor'), p);
  for (const p of ['sement77', '482913']) assert.equal(passwordProblem(p, 'sardor'), '');
});

test("saqlangan parol xotiradan ketadi, yangi yozilgani qoladi", () => {
  const sent = [{ id: 1, name: 'A', password: 'sement77' }, { id: 2, name: 'B', password: 'eski7788' }, { id: 3, name: 'C' }];
  const now = [{ id: 1, name: 'A', password: 'sement77' }, { id: 2, name: 'B', password: 'yangi778' }, { id: 3, name: 'C' }];
  assert.deepEqual(forgetPasswords(now, sent), [{ id: 1, name: 'A', hasPassword: true }, now[1], now[2]]);
  assert.equal(forgetPasswords(now, [{ id: 3 }]), now);
});
