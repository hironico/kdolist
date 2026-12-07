/**
 * Prices for Shopia: a price written by a person in the name or the description
 * of a gift ("30€", "environ 29,99 euros"...), and the helpers used to sort and
 * display the prices read from the pages.
 */

const CURRENCY_SYMBOLS = { '€': 'EUR', '$': 'USD', '£': 'GBP' };
const CURRENCY_WORDS = { euro: 'EUR', euros: 'EUR', eur: 'EUR', dollar: 'USD', dollars: 'USD', usd: 'USD', livre: 'GBP', livres: 'GBP', gbp: 'GBP' };

// number: 1 299,50 / 1.299,50 / 1,299.50 / 30 / 29.9
const NUMBER = '(\\d{1,3}(?:[ .\\u00a0\\u202f]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const SYMBOL_AFTER = new RegExp(`${NUMBER}\\s?([€$£])`, 'g');
const SYMBOL_BEFORE = new RegExp(`([€$£])\\s?${NUMBER}`, 'g');
const WORD_AFTER = new RegExp(`${NUMBER}\\s?(euros?|eur|dollars?|usd|livres?|gbp)\\b`, 'gi');

/** "1 299,50" -> 1299.5 ; "29.9" -> 29.9 ; "1.299,50" -> 1299.5 */
const parseAmount = (raw) => {
  const text = String(raw).replace(/[\s\u00a0\u202f]/g, '');
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  let normalized = text;
  if (lastComma !== -1 && lastDot !== -1) {
    // the last separator is the decimal one
    normalized = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (lastComma !== -1) {
    normalized = /,\d{3}$/.test(text) && text.split(',').length > 2 ? text.replace(/,/g, '') : text.replace(',', '.');
  } else if (lastDot !== -1 && /\.\d{3}$/.test(text)) {
    normalized = text.replace(/\./g, ''); // 1.299 -> 1299
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : NaN;
};

/**
 * Prices written in a free text. Only amounts followed / preceded by a currency
 * are taken ("lot de 3" or "42100" are not prices).
 * @returns [{ amount, currency }] in the order of the text
 */
const pricesInText = (text) => {
  const source = String(text || '');
  const found = [];
  const add = (index, raw, currency) => {
    const amount = parseAmount(raw);
    if (Number.isFinite(amount) && amount > 0 && amount < 1000000) found.push({ index, amount, currency });
  };
  let match;
  SYMBOL_AFTER.lastIndex = 0;
  while ((match = SYMBOL_AFTER.exec(source))) add(match.index, match[1], CURRENCY_SYMBOLS[match[2]]);
  SYMBOL_BEFORE.lastIndex = 0;
  while ((match = SYMBOL_BEFORE.exec(source))) add(match.index, match[2], CURRENCY_SYMBOLS[match[1]]);
  WORD_AFTER.lastIndex = 0;
  while ((match = WORD_AFTER.exec(source))) add(match.index, match[1], CURRENCY_WORDS[match[2].toLowerCase()]);
  return found
    .sort((a, b) => a.index - b.index)
    .filter((entry, i, all) => i === 0 || entry.index !== all[i - 1].index)
    .map(({ amount, currency }) => ({ amount, currency }));
};

/** Display of an amount: 1299.5 -> "1 299,50". */
const formatAmount = (amount) =>
  amount
    .toFixed(Number.isInteger(amount) ? 0 : 2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');

/** The price used to sort a gift: the highest of its known prices (the one the person would pay at most). */
const sortPrice = (prices) => (prices.length > 0 ? Math.max(...prices) : NaN);

module.exports = { parseAmount, pricesInText, formatAmount, sortPrice };
