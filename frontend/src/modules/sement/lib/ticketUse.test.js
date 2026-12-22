import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketUse } from './ticketUse.js';

const T = { number: 'A-26008982', usedTonna: 0 };

test('yuklar tiket raqami bo\'yicha yig\'iladi, yozilish farqi muhim emas', () => {
  const r = ticketUse(T, [
    { id: 1, contractNo: 'A26008982', tons: 30 },
    { id: 2, cardName: 'А26008982 (7)', tons: 20.5 },
    { id: 3, contractNo: 'A26000001', tons: 99 },
    { id: 4, contractNo: 'A26008982', tons: 10, pending: true },
  ]);
  assert.equal(r.used, 50.5);
  assert.equal(r.loads.length, 2);
});

test('yukka bog\'langan sotuv ikki marta sanalmaydi, bog\'lanmagani sanaladi', () => {
  const recv = [{ id: 1, contractNo: 'A26008982', tons: 30 }];
  const sales = [{ id: 5, recvId: 1, contractNo: 'A26008982', tons: 30 }, { id: 6, contractNo: 'A26008982', tons: 4 }];
  assert.equal(ticketUse({ ...T, usedTonna: 1 }, recv, sales).used, 35);
});

test('raqamsiz tiket raqamsiz yuklarni o\'ziga olmaydi', () => {
  assert.equal(ticketUse({ number: '' }, [{ id: 1, tons: 5 }]).used, 0);
});
