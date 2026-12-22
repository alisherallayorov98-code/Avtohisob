import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AUDIT_HELP } from './auditHelp.js';

test('har bir tekshiruv uchun nima qilish kerakligi yozilgan', () => {
  const src = readFileSync(new URL('./auditState.js', import.meta.url), 'utf8');
  const codes = [...src.matchAll(/F\('(?:xato|ogoh)', '([a-z-]+)'/g)].map(m => m[1]);
  assert.ok(codes.length > 10);
  assert.deepEqual([...new Set(codes)].sort(), Object.keys(AUDIT_HELP).sort());
});
