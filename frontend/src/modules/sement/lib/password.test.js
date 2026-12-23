import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordProblem } from './password.js';

test("oson parol o'tmaydi", () => {
  for (const p of ['', '1234', '111111', '123456', 'Sardor']) assert.ok(passwordProblem(p, 'sardor'), p);
  for (const p of ['sement77', '482913']) assert.equal(passwordProblem(p, 'sardor'), '');
});
