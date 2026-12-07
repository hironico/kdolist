/**
 * The report of Shopia about the gifts of ONE member: all his lists, with the full
 * descriptions, the links, and (when asked) the product data read on the pages
 * linked to the gifts: price, availability. The server sorts by price itself, so
 * the model never has to compare numbers.
 *
 * Where a price comes from, in this order:
 *  1. the page of one of the links of the gift (product data, Shopify),
 *  2. a price written by the person in the name / description of the gift.
 * (A web search for the gifts still without price is done by the controller.)
 */
const { pricesInText, formatAmount, sortPrice } = require('./shopiaPrice');
const { readLink } = require('./shopiaLinkReader');

const MAX_LINKS_PER_GIFT = 2;
// One shop is read one page after the other (never flooded) and for 8 pages at most.
const MAX_LINKS_PER_HOST = 8;
const MAX_DESCRIPTION_CHARS = 300;
const MAX_NAME_CHARS = 120;

const clean = (text, max) => {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (_error) {
    return '';
  }
};

/**
 * Runs `task` for every item, `limit` at a time, and stops starting new ones once
 * the deadline is over (the items not started are returned as `skipped`).
 */
const runLimited = async (items, limit, deadline, task) => {
  const results = new Array(items.length);
  let next = 0;
  let skipped = 0;
  const worker = async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      if (Date.now() >= deadline) {
        skipped++;
        continue;
      }
      results[index] = await task(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return { results, skipped };
};

/**
 * Chooses the links to try: at most MAX_LINKS_PER_GIFT per gift, MAX_LINKS_PER_HOST per
 * shop and `limit` in all (the first link of each gift comes first).
 */
const chooseLinks = (gifts, limit) => {
  const chosen = [];
  const perHost = new Map();
  for (let round = 0; round < MAX_LINKS_PER_GIFT; round++) {
    for (const gift of gifts) {
      const url = gift.urls[round];
      if (!url || chosen.length >= limit) continue;
      const host = hostOf(url);
      if ((perHost.get(host) || 0) >= MAX_LINKS_PER_HOST) continue;
      perHost.set(host, (perHost.get(host) || 0) + 1);
      chosen.push({ gift, url });
    }
  }
  return chosen;
};

/** The price of a gift and where it comes from: { prices, currency, source } (prices empty when unknown). */
const resolvePrice = (gift) => {
  const pages = gift.pages.filter((page) => page.ok && page.data.prices.length > 0);
  if (pages.length > 0) {
    return { prices: pages.flatMap((page) => page.data.prices), currency: pages[0].data.currency, source: 'page', readAt: pages[0].readAt, host: pages[0].host };
  }
  const written = pricesInText(`${gift.name} ${gift.description}`);
  if (written.length > 0) {
    return { prices: written.map((p) => p.amount), currency: written[0].currency, source: 'texte du cadeau' };
  }
  return { prices: [], currency: '', source: '' };
};

/**
 * @param gifts the gifts of the member: [{ number, list, name, description, isFavorite, reserved, urls }]
 *   (reserved is always false for the lists of the user: his reservations are a surprise)
 * @param options { readLinks, maxLinks, concurrency, timeBudgetMs, linkTimeoutMs, linkMaxChars }
 * @returns { gifts: [{ ...gift, pages, price }], stats }
 */
const buildMemberReport = async (gifts, options) => {
  const { readLinks, maxLinks, concurrency, timeBudgetMs, linkTimeoutMs, linkMaxChars } = options;
  const items = gifts.map((gift) => ({ ...gift, pages: [], price: { prices: [], currency: '', source: '' } }));
  const stats = { gifts: items.length, withLinks: items.filter((g) => g.urls.length > 0).length, linksRead: 0, linksOk: 0, linksBlocked: 0, linksSkipped: 0, incomplete: false };

  if (readLinks) {
    // More links than maxLinks are tried: the pages of the shops that refuse the robots are
    // not requested (see below) and do not count in maxLinks.
    const chosen = chooseLinks(items, maxLinks * 3);
    const totalLinks = items.reduce((total, g) => total + g.urls.length, 0);
    const deadline = Date.now() + timeBudgetMs;
    const blockedHosts = new Set();
    const chains = new Map(); // one page after the other for a given shop
    let requested = 0; // pages really requested (the blocked shops are not counted: no request)
    const { results } = await runLimited(chosen, concurrency, deadline, ({ url }) => {
      const host = hostOf(url);
      const run = async () => {
        // A shop that refuses the robots refuses all its pages: once one answered "blocked", the
        // other pages of that shop are not requested (the time goes to the shops that answer).
        if (blockedHosts.has(host)) return { ok: false, blocked: true, hostBlocked: true, host, hint: 'Ce site refuse la lecture automatique de ses pages.' };
        if (Date.now() >= deadline || requested >= maxLinks) return null;
        requested++;
        const result = await readLink(url, { timeoutMs: linkTimeoutMs, maxChars: linkMaxChars });
        if (result.hostBlocked) blockedHosts.add(host);
        return result;
      };
      const previous = chains.get(host) || Promise.resolve();
      const current = previous.then(run, run);
      chains.set(host, current.catch(() => {}));
      return current;
    });
    let notRead = 0;
    chosen.forEach(({ gift, url }, index) => {
      const result = results[index];
      if (!result) {
        notRead++;
        return;
      }
      gift.pages.push({ ...result, address: url });
      stats.linksRead++;
      if (result.ok) stats.linksOk++;
      else stats.linksBlocked++;
    });
    // not read: left out by the time budget or by the limit, or never tried (more links than `chosen`)
    stats.linksSkipped = notRead + (totalLinks - chosen.length);
    stats.incomplete = stats.linksSkipped > 0;
  }

  items.forEach((gift) => {
    gift.price = resolvePrice(gift);
  });
  return { gifts: items, stats };
};

/** Sorts the gifts by price (the gifts without a price at the end), in a stable way. */
const sortGifts = (gifts, order) => {
  if (order !== 'price_desc' && order !== 'price_asc') return gifts;
  const direction = order === 'price_desc' ? -1 : 1;
  return [...gifts].sort((a, b) => {
    const pa = sortPrice(a.price.prices);
    const pb = sortPrice(b.price.prices);
    if (Number.isNaN(pa) !== Number.isNaN(pb)) return Number.isNaN(pa) ? 1 : -1;
    if (Number.isNaN(pa)) return a.number - b.number;
    return (pa - pb) * direction || a.number - b.number;
  });
};

/** One gift as the lines given to the model. */
const formatGift = (gift, { readLinks }) => {
  const flags = `${gift.isFavorite ? ' ★ favori' : ''}${gift.reserved ? ' ✓ déjà réservé' : ''}`;
  const lines = [`${gift.number}. ${clean(gift.name, MAX_NAME_CHARS) || '(sans nom)'}${flags} [liste : ${clean(gift.list, 40)}]`];
  const description = clean(gift.description, MAX_DESCRIPTION_CHARS);
  if (description) lines.push(`   Description : ${description}`);

  const { prices, currency, source, readAt, host } = gift.price;
  if (prices.length > 0) {
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    const range = low === high ? formatAmount(low) : `${formatAmount(low)} à ${formatAmount(high)}`;
    const origin =
      source === 'page'
        ? `lu sur ${host} le ${readAt}`
        : source === 'recherche web'
          ? `trouvé dans une recherche web${host ? ` (${host})` : ''}, à vérifier`
          : 'prix écrit dans le cadeau, à vérifier';
    lines.push(`   Prix : ${range} ${currency || ''} (${origin})`.replace(/\s+\(/, ' ('));
  } else if (readLinks && gift.urls.length > 0) {
    const reasons = [...new Set(gift.pages.map((page) => (page.ok ? 'page lue sans prix' : 'page illisible')))];
    lines.push(`   Prix : inconnu (${reasons.join(', ') || 'liens non lus'}) → à chercher avec web_search`);
  } else if (gift.urls.length === 0) {
    lines.push('   Prix : inconnu (aucun lien) → à chercher avec web_search');
  }

  gift.pages
    .filter((page) => page.ok && page.data.availability)
    .slice(0, 1)
    .forEach((page) => lines.push(`   Disponibilité : ${page.data.availability} (${page.host})`));
  gift.urls.forEach((url) => lines.push(`   Lien : ${url}`));
  return lines.join('\n');
};

/**
 * The report as text for the model: a summary, then the gifts (sorted when asked),
 * limited to `maxChars` characters (the model is told when gifts are left out).
 * @param member { name, number }
 */
const formatMemberReport = (member, report, { order, readLinks, maxChars, listFilter }) => {
  const { stats } = report;
  const sorted = sortGifts(report.gifts, order);
  const withPrice = sorted.filter((gift) => gift.price.prices.length > 0).length;

  const header = [
    `Cadeaux de ${member.name}${listFilter ? ` (liste « ${listFilter} »)` : ''} : ${stats.gifts} cadeau(x), ${stats.withLinks} avec lien(s).`,
    readLinks
      ? `Pages lues : ${stats.linksOk} lisible(s), ${stats.linksBlocked} illisible(s)${stats.linksSkipped > 0 ? `, ${stats.linksSkipped} non lue(s)` : ''}.`
      : 'Les pages des liens n\'ont pas été lues (read_links=false).',
    `Prix connus : ${withPrice} cadeau(x) sur ${stats.gifts}.`,
    order === 'price_desc' ? 'Tri : du plus cher au moins cher (les cadeaux sans prix à la fin).' : order === 'price_asc' ? 'Tri : du moins cher au plus cher (les cadeaux sans prix à la fin).' : '',
    stats.incomplete ? 'ATTENTION : lecture incomplète (limite de liens ou de temps atteinte) : le plus cher / le moins cher peut manquer.' : '',
  ].filter(Boolean);

  const blocks = sorted.map((gift) => formatGift(gift, { readLinks }));
  const kept = [];
  let size = header.join('\n').length;
  for (const block of blocks) {
    if (size + block.length + 1 > maxChars) break;
    kept.push(block);
    size += block.length + 1;
  }
  const left = blocks.length - kept.length;
  const footer = left > 0 ? [`(${left} cadeau(x) non affiché(s) faute de place ; ils sont ${order ? 'après dans le tri' : 'les derniers de la liste'}.)`] : [];
  return [...header, ...kept, ...footer].join('\n');
};

module.exports = { buildMemberReport, formatMemberReport, sortGifts, chooseLinks, resolvePrice, runLimited, clean, hostOf, MAX_DESCRIPTION_CHARS, MAX_NAME_CHARS, MAX_LINKS_PER_GIFT };
