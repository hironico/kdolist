// Tests of the detection of the members named in a question: node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');

const { findNamedMembers, resolveMentionedMembers, mentionsPrice, priceOrder } = require('./shopiaMembers');

const members = [
  { id: 'me', firstname: 'Nico', lastname: 'Durand' },
  { id: 'p1', firstname: 'Paul', lastname: 'Martin' },
  { id: 'p2', firstname: 'Paul', lastname: 'Bernard' },
  { id: 'm1', firstname: 'Marie', lastname: 'Martin' },
  { id: 'c1', firstname: 'Clémence', lastname: 'Lefèvre' },
  { id: 'j1', firstname: 'Jean-Pierre', lastname: 'Roux' },
  { id: 'a1', firstname: 'Al', lastname: 'Petit' },
];
const named = (text) => [...findNamedMembers(members, text, 'me')].sort();
const talk = (...texts) => texts.map((content, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content }));

test('full name designates one member', () => {
  assert.deepStrictEqual(named('Le cadeau le plus cher de Paul Martin ?'), ['p1']);
});

test('a full name wins over its first name, but another first name still counts', () => {
  assert.deepStrictEqual(named('Paul Martin'), ['p1']);
  assert.deepStrictEqual(named('Paul Bernard et Marie'), ['m1', 'p2']);
});

test('first name designates every member with it, ignoring case and accents', () => {
  assert.deepStrictEqual(named('idee pour PAUL'), ['p1', 'p2']);
  assert.deepStrictEqual(named('un cadeau pour clemence'), ['c1']);
  assert.deepStrictEqual(named('Et pour Jean-Pierre ?'), ['j1']);
});

test('a last name shared by several members designates nobody, a unique one does', () => {
  assert.deepStrictEqual(named('un cadeau pour les Martin'), []);
  assert.deepStrictEqual(named('un cadeau pour Lefèvre'), ['c1']);
  assert.deepStrictEqual(named('un cadeau pour Roux'), ['j1']);
});

test('the user himself is never designated, names under 3 letters are ignored', () => {
  assert.deepStrictEqual(named('Je suis Nico Durand, une idée pour moi ?'), []);
  assert.deepStrictEqual(named('Et Al ?'), []);
});

test('the most recent message naming somebody decides', () => {
  const ids = (messages) => resolveMentionedMembers(members, messages, 'me');
  assert.deepStrictEqual(ids(talk('Le plus cher de Paul Martin ?')), ['p1']);
  assert.deepStrictEqual(ids(talk('Le plus cher de Paul Martin ?', 'Voici...', 'Et le moins cher ?')), ['p1']);
  assert.deepStrictEqual(ids(talk('Le plus cher de Paul Martin ?', 'Voici...', 'Et pour Marie ?')), ['m1']);
  assert.deepStrictEqual(ids(talk('Une idée de cadeau ?')), []);
});

test('too many members named: nobody (no pre-read)', () => {
  assert.deepStrictEqual(resolveMentionedMembers(members, talk('Paul, Marie, Clémence et Jean-Pierre ?'), 'me', 3), []);
  assert.strictEqual(resolveMentionedMembers(members, talk('Marie, Clémence et Jean-Pierre ?'), 'me', 3).length, 3);
});

test('a nickname is not a member', () => {
  assert.deepStrictEqual(named('un cadeau pour Papa'), []);
});

test('order of a question about prices', () => {
  ['Quel est le cadeau le moins cher ?', 'le moins chère', 'quelque chose de pas cher', 'le plus abordable', 'le moins cher de Paul'].forEach((text) => {
    assert.strictEqual(priceOrder(text), 'price_asc', text);
  });
  ['Quel est le cadeau le plus cher ?', 'Combien coûte la liste ?', 'budget total'].forEach((text) => {
    assert.strictEqual(priceOrder(text), 'price_desc', text);
  });
});

test('questions about prices', () => {
  ['Quel est le cadeau le plus cher ?', 'combien coûte-t-il', 'Budget total ?', 'le moins cher de Paul', 'à moins de 30 €', 'quel est le prix', 'Le plus chère'].forEach((text) => {
    assert.strictEqual(mentionsPrice(text), true, text);
  });
  ['Une idée pour Paul ?', 'Détaille la liste de Marie', 'Où acheter le livre ?'].forEach((text) => {
    assert.strictEqual(mentionsPrice(text), false, text);
  });
});
