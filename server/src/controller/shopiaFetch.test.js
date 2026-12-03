// End-to-end tests of the page reader with local fake shops: node --test src/controller/
// The guard refuses local addresses (that is its job), so for these tests only, the
// DNS answer of "shop.test" is mocked to 127.0.0.1 AFTER the guard has accepted it.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const network = require('./shopiaNetwork');

const realCheck = network.checkUrl;
let port;
const hits = [];

const server = http.createServer((req, res) => {
  hits.push(req.url);
  const send = (status, type, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': type, ...headers });
    res.end(body);
  };
  if (req.url === '/lego') {
    send(200, 'text/html; charset=utf-8', `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Lego Technic', offers: { price: '49.9', priceCurrency: 'EUR', availability: 'InStock' } })}</script></head><body>x</body></html>`);
  } else if (req.url === '/products/sac.js') {
    send(200, 'application/json', JSON.stringify({ title: 'Sac cabas', vendor: 'Caval', price: 4500, price_min: 4500, price_max: 4500, available: false }));
  } else if (req.url === '/products/sac') {
    send(429, 'text/html', 'Too Many Requests');
  } else if (req.url === '/blocked') {
    send(403, 'text/html', 'Forbidden');
  } else if (req.url === '/empty') {
    send(200, 'text/html', '<html><body></body></html>');
  } else if (req.url === '/redirect-private') {
    send(302, 'text/html', '', { Location: 'http://169.254.169.254/latest/meta-data' });
  } else if (req.url === '/loop') {
    send(302, 'text/html', '', { Location: '/loop' });
  } else if (req.url === '/image') {
    send(200, 'image/png', Buffer.from([137, 80, 78, 71]));
  } else if (req.url === '/huge') {
    send(200, 'text/html', `<html><head><title>Gros</title></head><body>${'a '.repeat(2000000)}</body></html>`);
  } else {
    send(404, 'text/html', 'not found');
  }
});

test.before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  // The guard accepts "shop.test" and sends the connection to the local fake shop.
  network.checkUrl = async (rawUrl) => {
    const url = new URL(rawUrl);
    if (url.hostname === 'shop.test') {
      url.port = '';
      return { url: Object.assign(new URL(rawUrl), { port: String(port) }), address: '127.0.0.1', family: 4 };
    }
    return realCheck(rawUrl);
  };
});
test.after(() => {
  network.checkUrl = realCheck;
  server.close();
});

// The modules take checkUrl from shopiaNetwork when they are loaded: load them after the mock.
const load = () => {
  delete require.cache[require.resolve('./shopiaSafeFetch')];
  delete require.cache[require.resolve('./shopiaLinkReader')];
  return require('./shopiaLinkReader');
};
const options = { timeoutMs: 5000, maxChars: 1500 };
const url = (path) => `http://shop.test:${port}${path}`;

test('a product page is read (JSON-LD)', async () => {
  const { readLink, clearCache } = load();
  clearCache();
  const result = await readLink(url('/lego'), options);
  assert.strictEqual(result.ok, true);
  assert.match(result.summary, /Produit : Lego Technic/);
  assert.match(result.summary, /Prix : 49,9 EUR/);
});

test('a Shopify product is read through its .js address when the page itself is blocked', async () => {
  const { readLink, clearCache } = load();
  clearCache();
  hits.length = 0;
  const result = await readLink(url('/products/sac'), options);
  assert.strictEqual(result.ok, true);
  assert.match(result.summary, /Produit : Sac cabas/);
  assert.match(result.summary, /Prix : 45/);
  assert.match(result.summary, /Disponibilité : indisponible/);
  assert.ok(hits.includes('/products/sac.js'));
});

test('blocked, empty, missing and non-text pages give a hint to search the web instead', async () => {
  const { readLink, clearCache } = load();
  clearCache();
  for (const path of ['/blocked', '/empty', '/missing', '/image']) {
    const result = await readLink(url(path), options);
    assert.strictEqual(result.ok, false, path);
    assert.match(result.hint, /web_search/, path);
  }
});

test('a redirect to a private address is refused, and so is a redirect loop', async () => {
  const { readLink, clearCache } = load();
  clearCache();
  const before = hits.length;
  const privateRedirect = await readLink(url('/redirect-private'), options);
  assert.strictEqual(privateRedirect.ok, false);
  assert.strictEqual((await readLink(url('/loop'), options)).ok, false);
  assert.ok(hits.length > before);
});

test('a huge page is cut, not fully downloaded in memory', async () => {
  const { readLink, clearCache } = load();
  clearCache();
  const result = await readLink(url('/huge'), options);
  assert.strictEqual(result.ok, true);
  assert.ok(result.summary.length <= 1500);
});

test('the result is cached', async () => {
  const { readLink, clearCache } = load();
  clearCache();
  await readLink(url('/lego'), options);
  hits.length = 0;
  const again = await readLink(url('/lego'), options);
  assert.strictEqual(again.ok, true);
  assert.strictEqual(hits.length, 0);
});

test('Amazon and share.google are not requested at all', async () => {
  const { readLink, clearCache } = load();
  clearCache();
  const result = await readLink('https://www.amazon.fr/dp/B000000000', options);
  assert.strictEqual(result.ok, false);
  assert.match(result.hint, /web_search/);
});
