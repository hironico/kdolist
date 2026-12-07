// Tests of the limits of the report of a member (links, time, size): node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const network = require('./shopiaNetwork');

const realCheck = network.checkUrl;
let port;

const shop = http.createServer((req, res) => {
  const send = () => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'P', offers: { price: '5', priceCurrency: 'EUR' } })}</script></head></html>`);
  };
  if (req.url.startsWith('/lent')) setTimeout(send, 600);
  else send();
});

test.before(async () => {
  await new Promise((resolve) => shop.listen(0, '127.0.0.1', resolve));
  port = shop.address().port;
  network.checkUrl = async (rawUrl) => {
    const url = new URL(rawUrl);
    if (url.hostname.endsWith('.test')) return { url: Object.assign(new URL(rawUrl), { port: String(port) }), address: '127.0.0.1', family: 4 };
    return realCheck(rawUrl);
  };
});
test.after(() => {
  network.checkUrl = realCheck;
  shop.close();
});

const load = () => {
  ['./shopiaSafeFetch', './shopiaLinkReader', './shopiaMemberGifts'].forEach((file) => delete require.cache[require.resolve(file)]);
  require('./shopiaLinkReader').clearCache();
  return require('./shopiaMemberGifts');
};
const gift = (number, name, path, extra = {}) => ({
  number, list: 'Noël', name, description: '', isFavorite: false, reserved: false,
  urls: path ? [`http://shop${number}.test:${port}${path}`] : [], ...extra,
});
const options = { readLinks: true, maxLinks: 40, concurrency: 6, timeBudgetMs: 10000, linkTimeoutMs: 5000, linkMaxChars: 1500 };
const member = { name: 'Paul Martin', number: 3 };

test('at most 8 pages per shop are chosen, and at most `limit` in all', async () => {
  const m = load();
  const same = Array.from({ length: 12 }, (_, n) => ({ number: n, urls: [`http://same.test:${port}/x${n}`] }));
  assert.strictEqual(m.chooseLinks(same, 100).length, 8, 'eight per host');
  const many = Array.from({ length: 10 }, (_, i) => gift(i + 1, `G${i}`, '/petit'));
  assert.strictEqual(m.chooseLinks(many, 4).length, 4, 'limit');
});

test('maxLinks limits the pages really requested, and the result says it is incomplete', async () => {
  const m = load();
  const many = Array.from({ length: 10 }, (_, i) => gift(i + 1, `G${i}`, '/petit'));
  const report = await m.buildMemberReport(many, { ...options, maxLinks: 4 });
  assert.strictEqual(report.stats.linksRead, 4);
  assert.strictEqual(report.stats.linksSkipped, 6);
  assert.strictEqual(report.stats.incomplete, true);
  const out = m.formatMemberReport(member, report, { order: 'price_desc', readLinks: true, maxChars: 12000 });
  assert.match(out, /ATTENTION : lecture incomplète/);
  assert.match(out, /6 non lue\(s\)/);
});

test('every page is read when there are fewer than maxLinks: the result is complete', async () => {
  const m = load();
  const report = await m.buildMemberReport([gift(1, 'A', '/petit'), gift(2, 'B', '/petit')], options);
  assert.strictEqual(report.stats.linksRead, 2);
  assert.strictEqual(report.stats.incomplete, false);
});

test('a shop that refuses the robots is asked once: its other pages are not requested', async () => {
  let requests = 0;
  const refusing = http.createServer((req, res) => {
    requests++;
    res.writeHead(403, { 'Content-Type': 'text/html' });
    res.end('no robots');
  });
  await new Promise((resolve) => refusing.listen(0, '127.0.0.1', resolve));
  const refusingPort = refusing.address().port;
  const previous = network.checkUrl;
  network.checkUrl = async (rawUrl) => {
    const url = new URL(rawUrl);
    if (url.hostname === 'refuse.test') return { url: Object.assign(new URL(rawUrl), { port: String(refusingPort) }), address: '127.0.0.1', family: 4 };
    return previous(rawUrl);
  };
  const m = load();
  try {
    const gifts = Array.from({ length: 6 }, (_, n) => ({ number: n + 1, list: 'L', name: `G${n}`, description: '', isFavorite: false, reserved: false, urls: [`http://refuse.test:${port}/p${n}`] }));
    const report = await m.buildMemberReport(gifts, options);
    assert.strictEqual(requests, 1, 'one request only');
    assert.strictEqual(report.stats.linksBlocked, 6, 'all the gifts say the page is unreadable');
    assert.strictEqual(report.stats.incomplete, false);
  } finally {
    network.checkUrl = previous;
    refusing.close();
  }
});

test('the pages of one shop are read one after the other', async () => {
  let running = 0;
  let peak = 0;
  const polite = http.createServer((req, res) => {
    running++;
    peak = Math.max(peak, running);
    setTimeout(() => {
      running--;
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><head><meta property="og:description" content="produit"></head></html>');
    }, 60);
  });
  await new Promise((resolve) => polite.listen(0, '127.0.0.1', resolve));
  const politePort = polite.address().port;
  const previous = network.checkUrl;
  network.checkUrl = async (rawUrl) => {
    const url = new URL(rawUrl);
    if (url.hostname === 'poli.test') return { url: Object.assign(new URL(rawUrl), { port: String(politePort) }), address: '127.0.0.1', family: 4 };
    return previous(rawUrl);
  };
  const m = load();
  try {
    const gifts = Array.from({ length: 5 }, (_, n) => ({ number: n + 1, list: 'L', name: `G${n}`, description: '', isFavorite: false, reserved: false, urls: [`http://poli.test:${port}/p${n}`] }));
    const report = await m.buildMemberReport(gifts, options);
    assert.strictEqual(peak, 1, 'never two requests at once to the same shop');
    assert.strictEqual(report.stats.linksOk, 5);
  } finally {
    network.checkUrl = previous;
    polite.close();
  }
});

test('the time budget gives a partial result', async () => {
  const m = load();
  const slow = Array.from({ length: 6 }, (_, i) => gift(i + 1, `Lent ${i}`, '/lent'));
  const started = Date.now();
  const report = await m.buildMemberReport(slow, { ...options, concurrency: 1, timeBudgetMs: 700 });
  assert.ok(Date.now() - started < 2500, 'stopped early');
  assert.strictEqual(report.stats.incomplete, true);
  assert.ok(report.stats.linksRead >= 1 && report.stats.linksRead < 6, `${report.stats.linksRead}`);
});

test('the text is limited to maxChars and says how many gifts are left out', async () => {
  const m = load();
  const many = Array.from({ length: 30 }, (_, i) => gift(i + 1, `Cadeau numéro ${i}`, '', { description: 'd'.repeat(200) }));
  const report = await m.buildMemberReport(many, { ...options, readLinks: false });
  const out = m.formatMemberReport(member, report, { order: '', readLinks: false, maxChars: 2000 });
  assert.ok(out.length <= 2200, `${out.length}`);
  assert.match(out, /\d+ cadeau\(x\) non affiché\(s\)/);
});

test('runLimited runs at most `limit` tasks at the same time', async () => {
  const m = load();
  let running = 0;
  let peak = 0;
  const { results } = await m.runLimited(Array.from({ length: 12 }, (_, i) => i), 3, Date.now() + 5000, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 15));
    running--;
    return n * 2;
  });
  assert.ok(peak <= 3 && peak >= 2, `peak ${peak}`);
  assert.deepStrictEqual(results, [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
});
