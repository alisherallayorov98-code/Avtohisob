import test from 'node:test';
import assert from 'node:assert/strict';
import { changesOf, didOf, filterLog, levelOf, textOf, warnOf } from './auditView.js';

const D = (d, h = 10) => new Date(2026, 11, d, h).getTime();
const log = [
  { ts: D(20), userName: 'Sardor', action: 'update', label: 'Qarz', text: { latn: '🔗 Ali' }, changes: [{ field: 'amount', from: 5000, to: 1000 }, { field: 'password', from: '$2b$x', to: '$2b$y' }], flags: [{ severity: 'medium', text: 'a' }, { severity: 'medium', text: 'a' }] },
  { ts: D(21, 23), userName: 'Olim', action: 'delete', label: 'Sotuv', text: 'Vali', flags: [{ severity: 'critical', text: 'b' }] },
  { ts: D(22), userName: 'Olim', action: 'create', label: 'Mijoz', text: 'Nodir', flags: [] },
];

test("o'zgarish oddiy so'z bilan, parol qiymati chiqmaydi", () => {
  const [sum, pass] = changesOf(log[0]);
  assert.match(sum, /^Summa: 5.000 edi, 1.000 bo'ldi$/);
  assert.equal(pass, 'Parol almashtirildi');
  assert.match(warnOf({ flags: [{ text: 'Sana 18.12.2026, 5600000 → 200' }] })[0], /^Sana 18\.12\.2026, 5.600.000 → 200$/);
  assert.deepEqual([didOf(log[1]), textOf(log[0]), warnOf(log[0])], ["O'chirdi", 'Ali', ['a']]);
});

test('filtr: daraja, xodim, qidiruv, kun', () => {
  assert.deepEqual(log.map(levelOf), ['check', 'critical', '']);
  const n = (f) => filterLog(log, f).length;
  assert.deepEqual([n({}), n({ level: 'check' }), n({ level: 'critical' }), n({ who: 'Olim' }), n({ q: 'vali' })], [3, 2, 1, 2, 1]);
  assert.equal(n({ from: '2026-12-21', to: '2026-12-21' }), 1);
});
