/**
 * What Shopia gets from a page linked to a gift: the product data (name, brand,
 * price, availability, rating, description) read from the JSON-LD / meta tags of
 * the page or from the JSON of a Shopify product, as a short text for the model.
 */
const { squash, readMetas, readTitle, visibleText, readJsonLd } = require('./shopiaHtml');

const PRODUCT_TYPE = /^(Product|ProductGroup|IndividualProduct|Book|Movie|MusicAlbum|VideoGame|Game|SoftwareApplication|Course)$/i;
const AVAILABILITY = {
  instock: 'en stock', instoreonly: 'en magasin seulement', onlineonly: 'en ligne seulement',
  limitedavailability: 'stock limité', outofstock: 'en rupture de stock', soldout: 'épuisé',
  preorder: 'précommande', presale: 'prévente', backorder: 'sur commande', discontinued: 'produit arrêté',
};

const typesOf = (node) => [].concat(node['@type'] || []).map((type) => String(type).split(/[/:#]/).pop());
const asText = (value) => {
  if (typeof value === 'string') return squash(value);
  return value && typeof value === 'object' ? asText(value.name) : '';
};
const toNumber = (value) => {
  if (value === undefined || value === null || value === '') return NaN;
  return Number(String(value).replace(/\s/g, '').replace(',', '.'));
};
const formatAmount = (amount) => String(Math.round(amount * 100) / 100).replace('.', ',');
const availabilityText = (value) => {
  const key = String(value || '').split(/[/#]/).pop().toLowerCase();
  return AVAILABILITY[key] || '';
};

const offersOf = (node) => {
  const offers = [];
  const add = (offer) => {
    if (!offer || typeof offer !== 'object') return;
    if (Array.isArray(offer)) {
      offer.forEach(add);
      return;
    }
    offers.push(offer);
    if (offer.offers) add(offer.offers);
  };
  add(node.offers);
  return offers;
};

/** Product data of an HTML page. */
const extractFromHtml = (html) => {
  const metas = readMetas(html);
  const product = readJsonLd(html).find((node) => typesOf(node).some((type) => PRODUCT_TYPE.test(type))) || {};
  const offers = offersOf(product);

  const prices = [];
  offers.forEach((offer) => {
    [offer.price, offer.lowPrice, offer.highPrice, offer.priceSpecification && offer.priceSpecification.price].forEach((value) => {
      const amount = toNumber(value);
      if (Number.isFinite(amount) && amount > 0) prices.push(amount);
    });
  });
  const metaPrice = toNumber(metas['product:price:amount'] || metas['og:price:amount']);
  if (prices.length === 0 && Number.isFinite(metaPrice) && metaPrice > 0) prices.push(metaPrice);

  const rating = product.aggregateRating || {};
  const availability = offers.map((offer) => availabilityText(offer.availability)).find(Boolean)
    || availabilityText(metas['product:availability'] || metas['og:availability']);

  const data = {
    name: asText(product.name) || metas['og:title'] || readTitle(html),
    brand: asText(product.brand) || metas['product:brand'] || metas['og:brand'] || '',
    prices,
    currency: asText(offers.find((offer) => offer.priceCurrency)?.priceCurrency)
      || metas['product:price:currency'] || metas['og:price:currency'] || '',
    availability,
    rating: toNumber(rating.ratingValue),
    ratingCount: toNumber(rating.reviewCount || rating.ratingCount),
    description: asText(product.description) || metas['og:description'] || metas.description || '',
    structured: Boolean(product.name || prices.length > 0),
  };
  if (!data.structured && !data.description) data.text = visibleText(html);
  return data;
};

/** Product data of the JSON of a Shopify product page (/products/<handle>.js, prices in cents). */
const extractFromShopify = (json) => {
  const cents = [json.price_min, json.price_max, json.price].map(Number).filter((value) => Number.isFinite(value) && value > 0);
  return {
    name: squash(json.title),
    brand: squash(json.vendor),
    prices: cents.length > 0 ? [Math.min(...cents) / 100, Math.max(...cents) / 100] : [],
    currency: '',
    availability: typeof json.available === 'boolean' ? (json.available ? 'en stock' : 'indisponible') : '',
    rating: NaN,
    ratingCount: NaN,
    description: squash(String(json.description || '').replace(/<[^>]+>/g, ' ')),
    structured: Boolean(json.title),
    shopify: true,
  };
};

/** The text given to the model, limited to `maxChars` characters. */
const formatSummary = (data, { host, readAt, maxChars }) => {
  const lines = [`Page lue le ${readAt} sur ${host}`];
  if (data.name) lines.push(`Produit : ${data.name}`);
  if (data.brand) lines.push(`Marque : ${data.brand}`);
  if (data.prices.length > 0) {
    const low = Math.min(...data.prices);
    const high = Math.max(...data.prices);
    const range = low === high ? formatAmount(low) : `${formatAmount(low)} à ${formatAmount(high)}`;
    lines.push(`Prix : ${range} ${data.currency || (data.shopify ? '(devise de la boutique)' : '')}`.trim());
  }
  if (data.availability) lines.push(`Disponibilité : ${data.availability}`);
  if (Number.isFinite(data.rating)) {
    const count = Number.isFinite(data.ratingCount) ? ` (${data.ratingCount} avis)` : '';
    lines.push(`Note : ${formatAmount(data.rating)}/5${count}`);
  }
  if (data.description) lines.push(`Description : ${data.description.slice(0, 700)}`);
  if (data.text) lines.push(`Texte de la page : ${data.text.slice(0, 700)}`);
  const summary = lines.join('\n');
  return summary.length > maxChars ? `${summary.slice(0, maxChars - 1)}…` : summary;
};

module.exports = { extractFromHtml, extractFromShopify, formatSummary };
