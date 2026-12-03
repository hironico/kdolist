/**
 * Small HTML helpers for the link reader of Shopia: entities, meta tags, title,
 * visible text and JSON-LD blocks. Regular expressions only (no HTML library in
 * the project); the pages are read, never executed.
 */

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', pound: '£', cent: '¢',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô',
  ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', deg: '°', copy: '©', reg: '®', times: '×',
};

const decodeEntities = (text) =>
  String(text || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch (_error) {
        return ' ';
      }
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });

/** Decoded text on one line. */
const squash = (text) => decodeEntities(text).replace(/\s+/g, ' ').trim();

const parseAttributes = (tag) => {
  const attributes = {};
  const regex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let match;
  while ((match = regex.exec(tag))) {
    attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attributes;
};

/** Content of the <meta> tags by property / name / itemprop (lower case). The first one wins. */
const readMetas = (html) => {
  const metas = {};
  const regex = /<meta\b[^>]*>/gi;
  let match;
  while ((match = regex.exec(html))) {
    const attributes = parseAttributes(match[0]);
    const key = (attributes.property || attributes.name || attributes.itemprop || '').toLowerCase();
    if (key && attributes.content !== undefined && metas[key] === undefined) metas[key] = squash(attributes.content);
  }
  return metas;
};

const readTitle = (html) => {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? squash(match[1]) : '';
};

/** Text shown on the page: without scripts, styles, head, comments and tags. */
const visibleText = (html) =>
  squash(
    html
      .slice(0, 600000)
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );

const collectNodes = (value, nodes, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 6) return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectNodes(item, nodes, depth + 1));
    return;
  }
  nodes.push(value);
  if (value['@graph']) collectNodes(value['@graph'], nodes, depth + 1);
  if (value.mainEntity) collectNodes(value.mainEntity, nodes, depth + 1);
};

/** All the objects of the application/ld+json blocks of the page (@graph flattened). */
const readJsonLd = (html) => {
  const nodes = [];
  const regex = /<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html))) {
    const raw = match[1]
      .trim()
      .replace(/^<!--|-->$/g, '')
      .replace(/^\/\*<!\[CDATA\[\*\/|\/\*\]\]>\*\/$/g, '');
    try {
      collectNodes(JSON.parse(raw), nodes);
    } catch (_error) {
      // invalid JSON in the page: ignored
    }
  }
  return nodes;
};

module.exports = { decodeEntities, squash, readMetas, readTitle, visibleText, readJsonLd };
