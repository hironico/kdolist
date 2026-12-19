// Tool loop of Shopia with the link reader, on the local database and fake services.
// Run: LOG_CONSOLE_DISABLED=true node --test src/controller/shopiaTools.test.js
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

const network = require('./shopiaNetwork');

let llmPort;
let shopPort;
let llmRequests = [];
let script = [];
const shopHits = [];

// Fake shop (the guard is told that shop.test is a public host: it connects to this local server).
const realCheck = network.checkUrl;
network.checkUrl = async (rawUrl) => {
  const url = new URL(rawUrl);
  if (url.hostname === 'shop.test') return { url: Object.assign(new URL(rawUrl), { port: String(shopPort) }), address: '127.0.0.1', family: 4 };
  return realCheck(rawUrl);
};

const shop = http.createServer((req, res) => {
  shopHits.push(req.url);
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Produit test', offers: { price: '12.5', priceCurrency: 'EUR', availability: 'InStock' } })}</script></head></html>`);
});

const llm = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw);
    llmRequests.push(body);
    const step = script[Math.min(llmRequests.length - 1, script.length - 1)];
    const message = body.tools ? step(body) : { role: 'assistant', content: 'Réponse finale' };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }));
  });
});

const call = (name, args, id = 'c1') => ({ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
const answer = (content) => ({ role: 'assistant', content });

let m;
let controller;
let me;
let links;

test.before(async () => {
  await new Promise((r) => llm.listen(0, '127.0.0.1', r));
  await new Promise((r) => shop.listen(0, '127.0.0.1', r));
  llmPort = llm.address().port;
  shopPort = shop.address().port;
  process.chdir(`${__dirname}/../..`);
  m = require('../model');
  controller = require('./shopiacontroller');
  await new Promise((r) => setTimeout(r, 1500));
  Object.assign(process.env, {
    SHOPIA_ENABLED: 'true', SHOPIA_LLM_MODEL: 'mock', SHOPIA_LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
    SHOPIA_SEARXNG_URL: '', SHOPIA_MAX_TOOL_ROUNDS: '3', SHOPIA_LINK_READER_ENABLED: 'true',
  });
  me = await m.GroupMembership.findOne({ where: { status: 'ADMIN' } });
});

test.after(async () => {
  network.checkUrl = realCheck;
  llm.close();
  shop.close();
  await m.sequelize.close();
});

const ask = (content = 'Combien coûte mon cadeau ?') => {
  llmRequests = [];
  return controller.chat(me.userId, [{ role: 'user', content }]);
};

test('gifts with links are marked #N in the context, with their addresses', async () => {
  const { context, linkIndex } = await controller.buildContext(me.userId);
  assert.ok(linkIndex.byNumber.size > 0, 'the database has gifts with links');
  const marks = context.match(/#\d+/g) || [];
  [...linkIndex.byNumber.keys()].forEach((n) => assert.ok(marks.includes(`#${n}`), `gift ${n} is marked`));
  // "|" separates the gifts of a list, so an address shows it as %7C
  [...linkIndex.byNumber.values()].forEach(({ urls }) =>
    urls.forEach((url) => assert.ok(context.includes(url.replace(/\|/g, '%7C')), 'the address of the gift is in the context')),
  );
  assert.strictEqual((await controller.buildContext(me.userId)).context, context, 'identical between builds');
});

test('the model sees the tool, the instruction and the addresses of the gifts with links', async () => {
  script = [() => answer('Rien à lire')];
  await ask();
  const [first] = llmRequests;
  assert.ok(first.tools.some((t) => t.function.name === 'read_gift_link'));
  assert.match(first.messages[0].content, /read_gift_link/);
  assert.match(first.messages[0].content, /#N/);
  assert.match(first.messages[0].content, /https?:\/\//, 'the context shows the links of the gifts');
});

test('read_gift_link reads the page of the gift and the answer gets the page as a source', async () => {
  // a real gift of the context gets a link to the fake shop (restored at the end)
  const { linkIndex } = await controller.buildContext(me.userId);
  const target = [...linkIndex.byNumber.entries()][0];
  const link = await m.Link.findOne({ where: { url: target[1].urls[0] } });
  const original = link.url;
  await link.update({ url: `http://shop.test:${shopPort}/produit` });
  try {
    script = [() => call('read_gift_link', { gift: target[0] }), () => answer('Il coûte 12,50 €')];
    shopHits.length = 0;
    const result = await ask();
    assert.ok(shopHits.includes('/produit'), 'the server read the page');
    const toolMessage = llmRequests[1].messages.find((x) => x.role === 'tool');
    const content = JSON.parse(toolMessage.content);
    assert.match(content.pages[0].summary, /Produit : Produit test/);
    assert.match(content.pages[0].summary, /Prix : 12,5 EUR/);
    assert.ok(result.sources.some((s) => s.url === `http://shop.test:${shopPort}/produit`));
    assert.strictEqual(result.reply, 'Il coûte 12,50 €');
  } finally {
    await link.update({ url: original });
  }
});

test('an unknown gift number, a string and an address given by the model are refused (nothing is read)', async () => {
  shopHits.length = 0;
  for (const args of [{ gift: 99999 }, { gift: '../../etc/passwd' }, { url: `http://shop.test:${shopPort}/x` }, { gift: -1 }, {}]) {
    script = [() => call('read_gift_link', args), () => answer('ok')];
    await ask();
    const tool = llmRequests[1].messages.find((x) => x.role === 'tool');
    assert.match(JSON.parse(tool.content).error, /Numéro de cadeau inconnu/, JSON.stringify(args));
  }
  assert.strictEqual(shopHits.length, 0);
});

test('the last request has no tools and no tool messages, with the page text given as text', async () => {
  const { linkIndex } = await controller.buildContext(me.userId);
  const number = [...linkIndex.byNumber.keys()][0];
  script = [() => call('read_gift_link', { gift: number }), () => call('read_gift_link', { gift: number }, 'c2'), () => call('read_gift_link', { gift: number }, 'c3')];
  await ask();
  const last = llmRequests[llmRequests.length - 1];
  assert.strictEqual(last.tools, undefined);
  assert.ok(!last.messages.some((x) => x.role === 'tool' || x.tool_calls));
  assert.match(last.messages[last.messages.length - 1].content, /Lien du cadeau/);
});

test('at most SHOPIA_LINK_READER_MAX_PER_QUESTION pages are read for one question', async () => {
  process.env.SHOPIA_LINK_READER_MAX_PER_QUESTION = '1';
  try {
    const { linkIndex } = await controller.buildContext(me.userId);
    const numbers = [...linkIndex.byNumber.keys()].slice(0, 3);
    script = [
      () => ({ role: 'assistant', content: null, tool_calls: numbers.map((n, i) => ({ id: `c${i}`, type: 'function', function: { name: 'read_gift_link', arguments: JSON.stringify({ gift: n }) } })) }),
      () => answer('ok'),
    ];
    await ask();
    const tools = llmRequests[1].messages.filter((x) => x.role === 'tool').map((x) => JSON.parse(x.content));
    assert.ok(tools.filter((t) => t.error && /Trop de pages/.test(t.error)).length >= numbers.length - 1);
  } finally {
    process.env.SHOPIA_LINK_READER_MAX_PER_QUESTION = '4';
  }
});

test('with the link reader disabled: no tool, no #N marker, no link instruction', async () => {
  process.env.SHOPIA_LINK_READER_ENABLED = 'false';
  try {
    script = [() => answer('ok')];
    await ask();
    assert.strictEqual(llmRequests[0].tools, undefined);
    const system = llmRequests[0].messages[0].content;
    assert.doesNotMatch(system.split('=== Données ===')[1], /#\d/);
    assert.doesNotMatch(system.split('Compétences')[0], /read_gift_link|member_gifts/);
  } finally {
    process.env.SHOPIA_LINK_READER_ENABLED = 'true';
  }
});

test('the system prompt is identical for a question about a gift with a link and a general one', async () => {
  script = [() => answer('a')];
  await ask('Une idée ?');
  const general = llmRequests[0].messages[0].content;
  await ask('Combien coûte le cadeau numéro 1 ?');
  assert.strictEqual(llmRequests[0].messages[0].content, general);
});
