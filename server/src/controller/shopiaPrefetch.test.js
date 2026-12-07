// The pre-read of the members named in a question, through chat(), on the local database
// with a fake model and a fake shop. Run: LOG_CONSOLE_DISABLED=true node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

const network = require('./shopiaNetwork');

let shopPort;
let llmRequests = [];
let script = [];
const shopHits = [];

const realCheck = network.checkUrl;
network.checkUrl = async (rawUrl) => {
  const url = new URL(rawUrl);
  if (url.hostname.endsWith('.test')) return { url: Object.assign(new URL(rawUrl), { port: String(shopPort) }), address: '127.0.0.1', family: 4 };
  return realCheck(rawUrl);
};

const shop = http.createServer((req, res) => {
  shopHits.push(req.url);
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Produit', offers: { price: '10', priceCurrency: 'EUR' } })}</script></head></html>`);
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
let data;
let others;

const full = (u) => [u.firstname, u.lastname].filter(Boolean).join(' ');
const giftsOf = (id) => data.lists.filter((l) => l.ownerId === id).flatMap((l) => l.gifts || []);

test.before(async () => {
  await new Promise((r) => llm.listen(0, '127.0.0.1', r));
  await new Promise((r) => shop.listen(0, '127.0.0.1', r));
  shopPort = shop.address().port;
  process.chdir(`${__dirname}/../..`);
  m = require('../model');
  controller = require('./shopiacontroller');
  await new Promise((r) => setTimeout(r, 1500));
  Object.assign(process.env, {
    SHOPIA_ENABLED: 'true', SHOPIA_LLM_MODEL: 'mock', SHOPIA_LLM_BASE_URL: `http://127.0.0.1:${llm.address().port}/v1`,
    SHOPIA_SEARXNG_URL: '', SHOPIA_MAX_TOOL_ROUNDS: '3', SHOPIA_MAX_CONTEXT_CHARS: '20000',
    SHOPIA_LINK_READER_ENABLED: 'true', SHOPIA_PREFETCH: 'members', SHOPIA_PREFETCH_READ_LINKS: 'always', SHOPIA_MEMBER_GIFTS_MAX_CHARS: '12000',
  });
  me = await m.GroupMembership.findOne({ where: { status: 'ADMIN' } });
  data = await controller.collectTribesData(me.userId);
  const count = (key) => {
    const counts = new Map();
    [...data.usersById.values()].forEach((u) => counts.set((u[key] || '').toLowerCase(), (counts.get((u[key] || '').toLowerCase()) || 0) + 1));
    return counts;
  };
  const firsts = count('firstname');
  // members with a unique first name, a name, and gifts
  others = [...data.usersById.values()].filter((u) => u.id !== me.userId && u.firstname && firsts.get(u.firstname.toLowerCase()) === 1 && giftsOf(u.id).length > 0);
});

test.after(async () => {
  network.checkUrl = realCheck;
  llm.close();
  shop.close();
  await m.sequelize.close();
});

const ask = (...texts) => {
  llmRequests = [];
  return controller.chat(me.userId, texts.map((content, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content })));
};
const lastUser = (request) => [...request.messages].reverse().find((x) => x.role === 'user').content;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('a question naming a member: the server reads his lists before the first request to the model', async () => {
  const target = others[0];
  script = [() => answer('Voici')];
  await ask(`Quel est le cadeau le plus cher de ${full(target)} ?`);
  assert.strictEqual(llmRequests.length, 1, 'no tool round needed');
  const user = lastUser(llmRequests[0]);
  assert.match(user, /\[Données lues par le serveur avant ta réponse\]/);
  assert.match(user, new RegExp(`Cadeaux de ${escape(full(target))}`));
  assert.match(user, /Tri : du plus cher au moins cher/);
  assert.match(user, /Pages lues : \d+ lisible/);
});

test('the system prompt (instructions + skills + data) is identical with and without a pre-read', async () => {
  script = [() => answer('a')];
  await ask('Une idée de cadeau ?');
  const general = llmRequests[0].messages[0].content;
  await ask(`Le plus cher de ${full(others[0])} ?`);
  assert.strictEqual(llmRequests[0].messages[0].content, general);
  assert.match(general, /Compétences/);
  assert.match(general, /comparer-les-prix/);
  assert.match(general, /M\d+/);
});

test('a general question: nothing is read', async () => {
  script = [() => answer('a')];
  shopHits.length = 0;
  await ask('Une idée de cadeau ?');
  assert.doesNotMatch(lastUser(llmRequests[0]), /Données lues par le serveur/);
  assert.strictEqual(shopHits.length, 0);
});

test('a follow-up without a name keeps the same member, a new name switches', async () => {
  const [a, b] = others;
  script = [() => answer('a')];
  await ask(`Le plus cher de ${full(a)} ?`, 'Voici...', 'Et le moins cher ?');
  assert.match(lastUser(llmRequests[0]), new RegExp(`Cadeaux de ${escape(full(a))}`));
  assert.match(lastUser(llmRequests[0]), /Tri : du moins cher au plus cher/);
  await ask(`Le plus cher de ${full(a)} ?`, 'Voici...', `Et pour ${b.firstname} ?`);
  assert.match(lastUser(llmRequests[0]), new RegExp(`Cadeaux de ${escape(full(b))}`));
});

test('the previous messages of the conversation are not changed, only the last one gets the pre-read', async () => {
  script = [() => answer('a')];
  await ask(`Le plus cher de ${full(others[0])} ?`, 'Voici...', 'Et le moins cher ?');
  const users = llmRequests[0].messages.filter((x) => x.role === 'user');
  assert.doesNotMatch(users[0].content, /Données lues/);
  assert.match(users[1].content, /Données lues/);
});

test('modes: SHOPIA_PREFETCH=off reads nothing, SHOPIA_PREFETCH_READ_LINKS=never / price', async () => {
  script = [() => answer('a')];
  const question = `Idée pour ${full(others[0])} ?`;
  process.env.SHOPIA_PREFETCH = 'off';
  await ask(question);
  assert.doesNotMatch(lastUser(llmRequests[0]), /Données lues/);
  process.env.SHOPIA_PREFETCH = 'members';

  process.env.SHOPIA_PREFETCH_READ_LINKS = 'never';
  await ask(question);
  assert.match(lastUser(llmRequests[0]), /n'ont pas été lues/);

  process.env.SHOPIA_PREFETCH_READ_LINKS = 'price';
  await ask(question);
  assert.match(lastUser(llmRequests[0]), /n'ont pas été lues/, 'no price in the question: lists only');
  await ask(`Le plus cher de ${full(others[0])} ?`);
  assert.match(lastUser(llmRequests[0]), /Pages lues :/, 'a price question reads the links');
  process.env.SHOPIA_PREFETCH_READ_LINKS = 'always';
});

test('too many members named: no pre-read', async () => {
  script = [() => answer('a')];
  process.env.SHOPIA_PREFETCH_MAX_MEMBERS = '1';
  try {
    await ask(`Des idées pour ${others[0].firstname} et ${others[1].firstname} ?`);
    assert.doesNotMatch(lastUser(llmRequests[0]), /Données lues/);
  } finally {
    process.env.SHOPIA_PREFETCH_MAX_MEMBERS = '3';
  }
});

test('the model asking again for the same member through member_gifts gets the stored report (no second read)', async () => {
  const target = others[0];
  script = [() => call('member_gifts', { member: full(target), read_links: true, sort: 'price_desc' }), () => answer('ok')];
  shopHits.length = 0;
  await ask(`Le plus cher de ${full(target)} ?`);
  const afterPrefetch = shopHits.length;
  const tool = llmRequests[1].messages.find((x) => x.role === 'tool');
  assert.match(JSON.parse(tool.content).note, /déjà lu/);
  assert.strictEqual(shopHits.length, afterPrefetch, 'the pages were not read twice');
});

test('member_gifts: unknown members are refused', async () => {
  for (const member of ['Personne Inconnue', 'M9999']) {
    script = [() => call('member_gifts', { member }), () => answer('ok')];
    await ask('Une idée ?');
    assert.match(JSON.parse(llmRequests[1].messages.find((x) => x.role === 'tool').content).error, /Membre inconnu/, member);
  }
});

test('the final request stays tool free after a pre-read, and the sources are returned', async () => {
  const target = others[0];
  script = [() => call('read_gift_link', { gift: 99999 }), () => call('read_gift_link', { gift: 99999 }, 'c2'), () => call('read_gift_link', { gift: 99999 }, 'c3')];
  const result = await ask(`Le plus cher de ${full(target)} ?`);
  const last = llmRequests[llmRequests.length - 1];
  assert.strictEqual(last.tools, undefined);
  assert.ok(!last.messages.some((x) => x.role === 'tool' || x.tool_calls));
  assert.match(lastUser(last), /Données lues par le serveur/);
  assert.ok(Array.isArray(result.sources));
});

test('privacy: the hidden gifts and the reservations of the user are not in his own report', async () => {
  const hidden = giftsOf(me.userId).filter((g) => g.isHidden);
  script = [() => call('member_gifts', { member: 'M1', read_links: false }), () => answer('ok')];
  await ask('Mes cadeaux ?');
  const report = JSON.parse(llmRequests[1].messages.find((x) => x.role === 'tool').content).report;
  assert.match(report, /Cadeaux de /);
  assert.doesNotMatch(report, /✓ déjà réservé/);
  hidden.forEach((g) => assert.ok(!report.includes(String(g.name).trim().slice(0, 40)), 'hidden gift left out'));
});
