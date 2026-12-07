/**
 * Finding the members of the tribes that a question is about.
 *
 * Names are compared without capitals and accents. A name matches when all its
 * words are in the text (composed names like "Jean-Pierre"); names under 3
 * letters are ignored.
 */

/** Lower case words of a text, without accents. */
const nameWords = (text) =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const hasName = (words, name) => {
  const parts = nameWords(name);
  return parts.length > 0 && parts.join('').length >= 3 && parts.every((word) => words.has(word));
};

/**
 * Members (other than the user) named in a text:
 *  1. full name ("Paul Martin"): exact,
 *  2. first name ("Paul"): every member with that first name,
 *  3. last name alone ("Martin"): only when ONE member has it (a family name shared
 *     by several members does not designate anybody).
 * @param members [{ id, firstname, lastname }]
 * @returns the Set of the ids of the members named
 */
const findNamedMembers = (members, text, userId = null) => {
  const words = new Set(nameWords(text));
  const candidates = members.filter((member) => member.id !== userId);
  const named = new Set();

  // A full name wins over its first name: "Paul Martin" is not every Paul.
  const fullNamed = new Set();
  candidates.forEach((member) => {
    if (member.firstname && member.lastname && hasName(words, `${member.firstname} ${member.lastname}`)) {
      named.add(member.id);
      fullNamed.add(nameWords(member.firstname).join(' '));
    }
  });
  candidates.forEach((member) => {
    if (!fullNamed.has(nameWords(member.firstname).join(' ')) && hasName(words, member.firstname)) named.add(member.id);
  });

  const lastnames = new Map();
  candidates.forEach((member) => {
    const key = nameWords(member.lastname).join(' ');
    if (key) lastnames.set(key, (lastnames.get(key) || 0) + 1);
  });
  candidates.forEach((member) => {
    if (lastnames.get(nameWords(member.lastname).join(' ')) === 1 && hasName(words, member.lastname)) named.add(member.id);
  });
  return named;
};

/**
 * Members the conversation is about: the ones named in the most recent user
 * message that names somebody (so "Et le moins cher ?" keeps talking about the
 * same person and "Et pour Marie ?" switches to Marie).
 * @param messages the conversation ({ role, content })
 * @param maxMembers more members than that in one message: nobody (no pre-read)
 * @returns the array of the member ids (empty when nobody, or too many people, is named)
 */
const resolveMentionedMembers = (members, messages, userId, maxMembers = 3) => {
  const userMessages = (messages || []).filter((message) => message.role === 'user');
  for (let i = userMessages.length - 1; i >= 0; i--) {
    const named = findNamedMembers(members, userMessages[i].content, userId);
    if (named.size > maxMembers) return [];
    if (named.size > 0) return [...named];
  }
  return [];
};

/** True when the text talks about prices (used by SHOPIA_PREFETCH_READ_LINKS=price). */
const mentionsPrice = (text) =>
  /\b(prix|co[uû]t\w*|cher|chers|ch[eè]re|budget|combien|tarif\w*|euros?|moins cher|valeur|vaut|valent|pas cher|abordable|[eé]conomique)\b|€/i.test(
    String(text || '').normalize('NFC'),
  );

/** Order asked by a question about prices: the cheapest first ("le moins cher"...) or, by default, the most expensive first. */
const priceOrder = (text) =>
  /(moins ch[eè]re?s?|pas ch[eè]re?s?|abordable|[eé]conomique|bon march[eé]|le plus petit prix|minimum|la moins on[eé]reuse)/i.test(
    String(text || '').normalize('NFC'),
  )
    ? 'price_asc'
    : 'price_desc';

module.exports = { nameWords, findNamedMembers, resolveMentionedMembers, mentionsPrice, priceOrder };
