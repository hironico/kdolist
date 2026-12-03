// Tests of the page extraction of Shopia: node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');

const { extractFromHtml, extractFromShopify, formatSummary } = require('./shopiaPageExtract');
const { decodeEntities, readMetas, readJsonLd } = require('./shopiaHtml');

const page = (head, body = '<p>Contenu</p>') => `<html><head>${head}</head><body>${body}</body></html>`;
const summary = (data) => formatSummary(data, { host: 'shop.fr', readAt: '1 janvier 2027', maxChars: 1500 });

test('product data from a JSON-LD Product (offers, brand, rating)', () => {
  const html = page(`<title>Lego</title><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Product', name: 'Lego Technic 42100', brand: { '@type': 'Brand', name: 'LEGO' },
    description: 'Une grue &amp; un chariot', aggregateRating: { ratingValue: '4.7', reviewCount: 120 },
    offers: { '@type': 'Offer', price: '399.99', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' },
  })}</script>`);
  const data = extractFromHtml(html);
  assert.strictEqual(data.name, 'Lego Technic 42100');
  assert.strictEqual(data.brand, 'LEGO');
  assert.deepStrictEqual(data.prices, [399.99]);
  assert.strictEqual(data.currency, 'EUR');
  assert.strictEqual(data.availability, 'en stock');
  assert.strictEqual(data.rating, 4.7);
  assert.strictEqual(data.description, 'Une grue & un chariot');
  const text = summary(data);
  assert.match(text, /Prix : 399,99 EUR/);
  assert.match(text, /Disponibilité : en stock/);
  assert.match(text, /Note : 4,7\/5 \(120 avis\)/);
});

test('product inside @graph, several offers (price range) and out of stock', () => {
  const html = page(`<script type="application/ld+json">${JSON.stringify({
    '@graph': [{ '@type': 'WebSite', name: 'Shop' }, { '@type': ['Product', 'Thing'], name: 'Pull',
      offers: [{ price: 40, priceCurrency: 'EUR', availability: 'OutOfStock' }, { price: '55,50', priceCurrency: 'EUR' }] }],
  })}</script>`);
  const data = extractFromHtml(html);
  assert.strictEqual(data.name, 'Pull');
  assert.deepStrictEqual(data.prices, [40, 55.5]);
  assert.strictEqual(data.availability, 'en rupture de stock');
  assert.match(summary(data), /Prix : 40 à 55,5 EUR/);
});

test('invalid JSON-LD is ignored and the og / product meta tags are used', () => {
  const html = page(`<script type="application/ld+json">{ not json </script>
    <meta property="og:title" content="Bougie &quot;Noël&quot;"><meta property="og:description" content="Parfum vanille">
    <meta property="product:price:amount" content="19.90"><meta property="product:price:currency" content="EUR">`);
  const data = extractFromHtml(html);
  assert.strictEqual(data.name, 'Bougie "Noël"');
  assert.deepStrictEqual(data.prices, [19.9]);
  assert.strictEqual(data.currency, 'EUR');
  assert.strictEqual(data.description, 'Parfum vanille');
});

test('a page without any product data gives its text, scripts and styles removed', () => {
  const html = page('<title>Accueil</title><style>.a{color:red}</style>', '<script>var secret = 1;</script><h1>Bienvenue</h1><p>Livres &amp; BD</p>');
  const data = extractFromHtml(html);
  assert.strictEqual(data.structured, false);
  assert.match(data.text, /Bienvenue Livres & BD/);
  assert.doesNotMatch(data.text, /secret|color:red/);
});

test('Shopify product JSON (prices in cents)', () => {
  const data = extractFromShopify({ title: 'Sac', vendor: 'Caval', price: 4500, price_min: 4500, price_max: 5900, available: true, description: '<p>Beau <b>sac</b></p>' });
  assert.strictEqual(data.name, 'Sac');
  assert.deepStrictEqual(data.prices, [45, 59]);
  assert.strictEqual(data.description, 'Beau sac');
  assert.match(summary(data), /Prix : 45 à 59 \(devise de la boutique\)/);
  assert.match(summary(data), /Disponibilité : en stock/);
});

test('the summary is limited to maxChars', () => {
  const long = formatSummary({ name: 'X', brand: '', prices: [], currency: '', availability: '', rating: NaN, ratingCount: NaN, description: 'a'.repeat(5000), structured: true }, { host: 'h', readAt: 'd', maxChars: 400 });
  assert.ok(long.length <= 400);
});

test('html helpers: entities, metas, json-ld', () => {
  assert.strictEqual(decodeEntities('caf&eacute; &#233; &#x41; &euro; &unknown;'), 'café é A € &unknown;');
  assert.strictEqual(readMetas('<meta name="Description" content="a"><meta name="description" content="b">').description, 'a');
  assert.strictEqual(readJsonLd('<script type="application/ld+json">[{"@type":"Product"}]</script>').length, 1);
});
