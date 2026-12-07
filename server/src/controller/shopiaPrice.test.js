// Tests of the prices written in the texts of the gifts: node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');

const { parseAmount, pricesInText, formatAmount, sortPrice } = require('./shopiaPrice');

test('amounts in the usual French and English formats', () => {
  assert.strictEqual(parseAmount('30'), 30);
  assert.strictEqual(parseAmount('29,99'), 29.99);
  assert.strictEqual(parseAmount('29.9'), 29.9);
  assert.strictEqual(parseAmount('1 299,50'), 1299.5);
  assert.strictEqual(parseAmount('1\u202f299'), 1299);
  assert.strictEqual(parseAmount('1.299,50'), 1299.5);
  assert.strictEqual(parseAmount('1,299.50'), 1299.5);
  assert.strictEqual(parseAmount('1.299'), 1299);
});

test('prices written with a currency', () => {
  assert.deepStrictEqual(pricesInText('Un casque à 30€'), [{ amount: 30, currency: 'EUR' }]);
  assert.deepStrictEqual(pricesInText('environ 29,99 €'), [{ amount: 29.99, currency: 'EUR' }]);
  assert.deepStrictEqual(pricesInText('€45'), [{ amount: 45, currency: 'EUR' }]);
  assert.deepStrictEqual(pricesInText('1 299 euros'), [{ amount: 1299, currency: 'EUR' }]);
  assert.deepStrictEqual(pricesInText('$20 ou 25 dollars'), [{ amount: 20, currency: 'USD' }, { amount: 25, currency: 'USD' }]);
  assert.deepStrictEqual(pricesInText('entre 20 et 30 EUR'), [{ amount: 30, currency: 'EUR' }]);
});

test('numbers that are not prices are ignored', () => {
  assert.deepStrictEqual(pricesInText('Lego 42100, lot de 3, taille 38'), []);
  assert.deepStrictEqual(pricesInText('Livre de 300 pages'), []);
  assert.deepStrictEqual(pricesInText(''), []);
  assert.deepStrictEqual(pricesInText(null), []);
  assert.deepStrictEqual(pricesInText('0 €'), []);
});

test('display and sort price', () => {
  assert.strictEqual(formatAmount(30), '30');
  assert.strictEqual(formatAmount(29.9), '29,90');
  assert.strictEqual(formatAmount(1299.5), '1\u202f299,50');
  assert.strictEqual(sortPrice([20, 35.5]), 35.5);
  assert.ok(Number.isNaN(sortPrice([])));
});
