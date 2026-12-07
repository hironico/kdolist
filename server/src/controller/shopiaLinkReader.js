/**
 * Link reader of Shopia: reads the page behind a link of a gift and gives the
 * model a short text about the product (name, brand, price, availability...).
 *
 * The model never gives an address: it names a gift of the context (🔗N) and the
 * server reads the links that belong to that gift (see shopiacontroller.js).
 * Many shops block robots (403 / 429): the result then says so and Shopia falls
 * back to a web search on the name of the gift and the shop.
 */
const logger = require('../logger');
const { extractFromHtml, extractFromShopify, formatSummary } = require('./shopiaPageExtract');
const { safeFetch } = require('./shopiaSafeFetch');

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const SHOPIFY_PRODUCT_PATH = /^(\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?products\/[^/?#]+)/i;
// Shops that answer robots with a page that holds no product information.
const NO_ROBOT_HOSTS = /(^|\.)(amazon\.[a-z.]+|amzn\.[a-z]+|a\.co|share\.google)$/i;

const cache = new Map();
const cached = (key) => {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.value;
};
const remember = (key, value) => {
  if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), value });
  return value;
};

const readDate = () => new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (_error) {
    return '';
  }
};

/** A page that was read: the text for the model and the product data (prices, availability...). */
const readable = (url, host, data, shownHost, maxChars) => {
  const readAt = readDate();
  return {
    ok: true,
    host,
    url,
    readAt,
    summary: formatSummary(data, { host: shownHost, readAt, maxChars }),
    data: {
      name: data.name || '',
      prices: data.prices || [],
      currency: data.currency || '',
      availability: data.availability || '',
    },
  };
};

/**
 * A page that could not be read. hostBlocked = the whole shop refuses (robots, 403 / 429) or
 * does not answer: the other pages of that shop are not worth trying (see shopiaMemberGifts).
 */
const blocked = (url, reason, hostBlocked = false) => ({
  ok: false,
  blocked: true,
  hostBlocked,
  host: hostOf(url),
  hint: `${reason} Utilise web_search avec le nom du cadeau et le site « ${hostOf(url)} » pour retrouver le produit et son prix.`,
});

/** Shopify shops: /products/<handle>.js gives the product as JSON even when the page itself is blocked. */
const readShopifyProduct = async (url, options) => {
  const match = new URL(url).pathname.match(SHOPIFY_PRODUCT_PATH);
  if (!match) return null;
  const jsonUrl = new URL(`${match[1]}.js`, url).toString();
  try {
    const response = await safeFetch(jsonUrl, { ...options, accept: 'application/json', userAgent: 'KDOlist-Shopia/1.0' });
    if (response.status !== 200 || !response.text) return null;
    const json = JSON.parse(response.text);
    return json && json.title ? { data: extractFromShopify(json), url: response.url } : null;
  } catch (_error) {
    return null;
  }
};

/**
 * Reads one linked page.
 * @param url the address of the link (from the database)
 * @returns { ok: true, host, url, summary } or { ok: false, blocked, hint }
 */
const readLink = async (url, { timeoutMs, maxChars }) => {
  const key = String(url).trim();
  const known = cached(key);
  if (known) return known;

  const host = hostOf(key);
  if (!host) return blocked(key, "L'adresse du lien n'est pas valide.");
  if (NO_ROBOT_HOSTS.test(host)) {
    return remember(key, blocked(key, 'Ce site ne montre pas ses produits aux robots.', true));
  }

  const options = { timeoutMs };
  try {
    const shopify = await readShopifyProduct(key, options);
    if (shopify) {
      return remember(key, readable(key, host, shopify.data, host, maxChars));
    }

    const response = await safeFetch(key, options);
    if (response.status === 403 || response.status === 429 || response.status === 401) {
      return remember(key, blocked(key, 'Ce site refuse la lecture automatique de ses pages.', true));
    }
    if (response.status >= 400) return blocked(key, `La page ne répond pas (erreur ${response.status}).`);
    if (!response.text) return blocked(key, "La page n'est pas lisible (ce n'est pas du texte).");

    const data = extractFromHtml(response.text);
    const informative = data.structured || data.description || (data.text && data.text.length > 80);
    if (!informative) return remember(key, blocked(key, 'La page ne contient pas de description de produit lisible.'));
    return remember(key, readable(key, host, data, hostOf(response.url) || host, maxChars));
  } catch (error) {
    // not cached: the problem may be temporary
    logger.warn(`Shopia: cannot read the link of ${host}: ${error.message}`);
    return blocked(key, 'La page est injoignable ou refusée.', true);
  }
};

module.exports = { readLink, clearCache: () => cache.clear() };
