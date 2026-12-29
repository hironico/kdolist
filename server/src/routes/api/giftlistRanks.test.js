const test = require('node:test');
const assert = require('node:assert');
const express = require('express');

const authPath = require.resolve('./auth');
const modelPath = require.resolve('../../model');
const loggerPath = require.resolve('../../logger');
const controllerPath = require.resolve('../../controller/giftlistcontroller');

let authorized = true;
let reorderResult = [];
const calls = [];
const controller = {
  isUserAuthorizedToEdit: async (listId, userId) => {
    calls.push({ method: 'authorize', listId, userId });
    return authorized;
  },
  reorderGiftRanks: async (listId, giftIds) => {
    calls.push({ method: 'reorder', listId, giftIds });
    return reorderResult;
  },
  touchList: async listId => calls.push({ method: 'touch', listId }),
};

// Keep this route test independent from the database and JWT configuration.
require.cache[authPath] = {
  exports: { authenticateJWT: (req, _res, next) => { req.user = { id: 'user-1' }; next(); } },
};
require.cache[modelPath] = {
  exports: { GiftList: {}, Gift: {}, User: {}, GroupAccess: {}, CONFIRMED_MEMBERSHIP_STATUSES: [] },
};
require.cache[loggerPath] = { exports: { error: () => {} } };
require.cache[controllerPath] = { exports: controller };

const { giftListApi } = require('./giftlist');
const app = express();
app.use(express.json());
app.use('/giftlist', giftListApi);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/giftlist/list-1/gifts/ranks`;
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
});

const putOrder = async body => fetch(baseUrl, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test.beforeEach(() => {
  authorized = true;
  reorderResult = [{ id: 'b', rank: 0 }, { id: 'a', rank: 1 }];
  calls.length = 0;
});

test('an editor can save the complete gift order', async () => {
  const response = await putOrder({ giftIds: ['b', 'a'] });
  assert.strictEqual(response.status, 200);
  assert.deepStrictEqual(await response.json(), { ranks: reorderResult });
  assert.deepStrictEqual(calls, [
    { method: 'authorize', listId: 'list-1', userId: 'user-1' },
    { method: 'reorder', listId: 'list-1', giftIds: ['b', 'a'] },
    { method: 'touch', listId: 'list-1' },
  ]);
});

test('a user without edit permission cannot reorder gifts', async () => {
  authorized = false;
  const response = await putOrder({ giftIds: ['b', 'a'] });
  assert.strictEqual(response.status, 403);
  assert.deepStrictEqual(calls, [
    { method: 'authorize', listId: 'list-1', userId: 'user-1' },
  ]);
});

test('a stale or incomplete order returns a conflict', async () => {
  reorderResult = null;
  const response = await putOrder({ giftIds: ['a'] });
  assert.strictEqual(response.status, 409);
  assert.ok(!calls.some(call => call.method === 'touch'));
});

test('a malformed request is rejected before authorization', async () => {
  const response = await putOrder({ giftIds: 'not-an-array' });
  assert.strictEqual(response.status, 400);
  assert.deepStrictEqual(calls, []);
});
