/**
 * Fetches a web page for the link reader of Shopia, with the safeguards of
 * shopiaNetwork.js: the address is checked again at every redirect and the
 * connection is made to the address that was checked (no second DNS lookup, so
 * no DNS rebinding), with size and time limits.
 */
const http = require('http');
const https = require('https');
const zlib = require('zlib');

const { checkUrl, UnsafeUrlError } = require('./shopiaNetwork');

const MAX_REDIRECTS = 5;
const MAX_BYTES = 1500000;
const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TEXT_TYPES = /^(text\/|application\/(xhtml\+xml|json|ld\+json))/i;

const charsetOf = (contentType, head) => {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(contentType || '');
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
  return (fromHeader || fromMeta || [])[1] || 'utf-8';
};

/** One request, no redirect followed. Resolves { status, headers, body (Buffer), url }. */
const requestOnce = ({ url, address, family }, { timeoutMs, accept, userAgent }) =>
  new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(
      url,
      {
        method: 'GET',
        // The connection goes to the address that was checked, whatever DNS says now.
        // Node 20+ may ask for all the addresses ({ all: true }): answer in the format asked.
        lookup: (_host, lookupOptions, callback) =>
          lookupOptions && lookupOptions.all
            ? callback(null, [{ address, family }])
            : callback(null, address, family),
        headers: {
          'User-Agent': userAgent,
          'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.7',
          // Some shops answer an empty page to a request that does not accept compression.
          'Accept-Encoding': 'gzip, deflate, br',
          // What the fetch() of Node sends: some shops accept it and refuse the request without it.
          'Sec-Fetch-Mode': 'cors',
          Accept: accept,
        },
        timeout: timeoutMs,
      },
      (response) => {
        const type = response.headers['content-type'] || '';
        const isRedirect = response.statusCode >= 300 && response.statusCode < 400 && response.headers.location;
        if (isRedirect || !TEXT_TYPES.test(type)) {
          response.resume();
          resolve({ status: response.statusCode, headers: response.headers, body: Buffer.alloc(0), url });
          return;
        }
        // The size limit applies to the DECOMPRESSED page (a small compressed answer can be huge).
        const encoding = String(response.headers['content-encoding'] || '').toLowerCase().trim();
        const decoder =
          encoding === 'gzip' || encoding === 'x-gzip' ? zlib.createGunzip()
            : encoding === 'deflate' ? zlib.createInflate()
              : encoding === 'br' ? zlib.createBrotliDecompress()
                : null;
        const source = decoder ? response.pipe(decoder) : response;

        const chunks = [];
        let total = 0;
        let finished = false;
        const done = () => {
          if (finished) return;
          finished = true;
          resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).subarray(0, MAX_BYTES), url });
        };
        source.on('data', (chunk) => {
          total += chunk.length;
          chunks.push(chunk);
          if (total >= MAX_BYTES) {
            // enough: the end of the page is not needed
            response.destroy();
            if (decoder) decoder.destroy();
            done();
          }
        });
        source.on('end', done);
        source.on('close', done);
        source.on('error', done); // truncated / invalid compressed data: keep what was read
        response.on('error', done);
      },
    );
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
    request.end();
  });

/**
 * GET an address (the redirects are followed by hand and each one is checked).
 * @returns { status, url, contentType, text } text is '' when the answer is not text
 */
// A page is asked as a page: some shops answer an EMPTY page when "application/json"
// is in the Accept header of an HTML request.
const HTML_ACCEPT = 'text/html,application/xhtml+xml,*/*;q=0.8';

const safeFetch = async (rawUrl, { timeoutMs = 10000, accept = HTML_ACCEPT, userAgent = BROWSER_UA } = {}) => {
  const deadline = Date.now() + timeoutMs;
  let current = rawUrl;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const target = await checkUrl(current);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('timeout');
    const result = await requestOnce(target, { timeoutMs: remaining, accept, userAgent });

    if (result.status >= 300 && result.status < 400 && result.headers.location) {
      current = new URL(result.headers.location, target.url).toString();
      continue;
    }
    const contentType = result.headers['content-type'] || '';
    let text = '';
    if (result.body.length > 0) {
      const charset = charsetOf(contentType, result.body.subarray(0, 4096).toString('latin1'));
      try {
        text = new TextDecoder(charset).decode(result.body);
      } catch (_error) {
        text = new TextDecoder('utf-8').decode(result.body);
      }
    }
    return { status: result.status, url: target.url.toString(), contentType, text };
  }
  throw new UnsafeUrlError('too many redirects');
};

module.exports = { safeFetch, BROWSER_UA };
