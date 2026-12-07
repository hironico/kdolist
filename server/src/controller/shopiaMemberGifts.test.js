// Tests of the report of a member (sorting, price sources): node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const network = require('./shopiaNetwork');

const realCheck = network.checkUrl;
let port;
const hits = [];

const product = (name, price) =>
  `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name, offers: { price, priceCurrency: 'EUR', availability: 'InStock' } })}</script></head></html>`;

const shop = http.createServer((req, res) => {
  hits.push(req.url);
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'text/html' });
    res.end(body);
  };
  if (req.url.startsWith('/cher')) send(200, product('Montre', '249.90'));
  else if (req.url.startsWith('/moyen')) send(200, product('Livre', '25'));
  else if (req.url.startsWith('/petit')) send(200, product('Bougie', '9.5'));
  else if (req.url.startsWith('/bloque')) send(403, 'no robots');
  else if (req.url.startsWith('/sansprix')) send(200, '<html><head><meta property="og:description" content="Un joli objet sans prix"></head></html>');
  else send(404, 'nope');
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
const gift = (number, name, paths, extra = {}) => ({
  number, list: 'Noël', name, description: '', isFavorite: false, reserved: false,
  urls: paths.map((p, i) => `http://shop${number}x${i}.test:${port}${p}`), ...extra,
});
const options = { readLinks: true, maxLinks: 40, concurrency: 6, timeBudgetMs: 10000, linkTimeoutMs: 5000, linkMaxChars: 1500 };
const member = { name: 'Paul Martin', number: 3 };
const text = (module, report, extra = {}) => module.formatMemberReport(member, report, { order: 'price_desc', readLinks: true, maxChars: 12000, ...extra });

test('prices read on the pages, sorted by the server, the gifts without a price at the end', async () => {
  const m = load();
  const gifts = [gift(1, 'Bougie', ['/petit']), gift(2, 'Sans lien', []), gift(3, 'Montre', ['/cher']), gift(4, 'Livre', ['/moyen']), gift(5, 'Objet', ['/sansprix']), gift(6, 'Bloqué', ['/bloque'])];
  const report = await m.buildMemberReport(gifts, options);
  const out = text(m, report);
  const order = ['Montre', 'Livre', 'Bougie'].map((name) => out.indexOf(`. ${name}`));
  assert.ok(order.every((index) => index > 0) && order[0] < order[1] && order[1] < order[2], out);
  assert.ok(out.indexOf('. Bougie') < out.indexOf('. Sans lien'), 'no price after the priced ones');
  assert.match(out, /Prix : 249,90 EUR \(lu sur shop3x0\.test le /);
  assert.match(out, /Prix connus : 3 cadeau\(x\) sur 6/);
  assert.match(out, /Prix : inconnu \(page illisible\)/);
  assert.match(out, /Prix : inconnu \(page lue sans prix\)/);
  assert.match(out, /Prix : inconnu \(aucun lien\)/);
  assert.match(out, /Disponibilité : en stock/);
  assert.match(out, /Lien : http:\/\/shop3x0\.test/);
  assert.strictEqual(report.stats.linksOk, 4);
  assert.strictEqual(report.stats.linksBlocked, 1);
});

test('ascending order puts the cheapest first', async () => {
  const m = load();
  const report = await m.buildMemberReport([gift(1, 'Montre', ['/cher']), gift(2, 'Bougie', ['/petit'])], options);
  const out = text(m, report, { order: 'price_asc' });
  assert.ok(out.indexOf('. Bougie') < out.indexOf('. Montre'));
});

test('a price written in the gift is used when the pages give none, and marked to verify', async () => {
  const m = load();
  const report = await m.buildMemberReport([gift(1, 'Casque à 79,90€', ['/bloque']), gift(2, 'Pull', ['/bloque'], { description: 'environ 45 euros' })], options);
  const out = text(m, report);
  assert.match(out, /Prix : 79,90 EUR \(prix écrit dans le cadeau, à vérifier\)/);
  assert.match(out, /Prix : 45 EUR \(prix écrit dans le cadeau, à vérifier\)/);
  assert.ok(out.indexOf('. Casque') < out.indexOf('. Pull'));
});

test('without read_links no page is read and the model is told', async () => {
  const m = load();
  hits.length = 0;
  const report = await m.buildMemberReport([gift(1, 'Montre', ['/cher'])], { ...options, readLinks: false });
  const out = text(m, report, { order: '', readLinks: false });
  assert.strictEqual(hits.length, 0);
  assert.match(out, /n'ont pas été lues/);
  assert.match(out, /Lien : http/);
});

test('reserved and favourite flags are shown', async () => {
  const m = load();
  const report = await m.buildMemberReport([gift(1, 'A', [], { isFavorite: true }), gift(2, 'B', [], { reserved: true })], { ...options, readLinks: false });
  const out = text(m, report, { order: '', readLinks: false, maxChars: 5000 });
  assert.match(out, /1\. A ★ favori/);
  assert.match(out, /2\. B ✓ déjà réservé/);
});
