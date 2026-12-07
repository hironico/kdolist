const { Op } = require('sequelize');
const { Group, GroupMembership, GiftList, Gift, Link, User, CONFIRMED_MEMBERSHIP_STATUSES } = require('../model');
const logger = require('../logger');
const { readLink } = require('./shopiaLinkReader');
const { resolveMentionedMembers, findNamedMembers, mentionsPrice, priceOrder } = require('./shopiaMembers');
const { buildMemberReport, formatMemberReport, MAX_LINKS_PER_GIFT } = require('./shopiaMemberGifts');
const { pricesInText } = require('./shopiaPrice');
const { getSkills, skillsPrompt } = require('./shopiaSkills');

/**
 * Shopia: the shopping assistant of KDO list.
 *
 * It sends to an OpenAI compatible chat completions API:
 *  - a system prompt with the gift lists of the confirmed members of the
 *    user's tribes (public identities only, never the emails),
 *  - the conversation sent by the client (user / assistant messages only),
 *  - a `read_gift_link` tool that reads the web page linked to a gift (the
 *    model names a gift number, the addresses stay on the server),
 *  - a `web_search` tool backed by a SearXNG instance, so the model can look
 *    for real products, prices and shops.
 *
 * Configuration: see the SHOPIA_* variables in .env.sample.
 */

const PUBLIC_USER_ATTRIBUTES = ['id', 'username', 'firstname', 'lastname'];

// All the lists the user can access are sent with EVERY request (so that the
// model never answers from a partial view), as compactly as possible: one line
// per list, short names and descriptions. The addresses of the gift links are NOT
// in the context (39% of its size): a gift that has links only carries a short
// number (🔗12) and the model reads the pages with the read_gift_link tool. The
// same text is sent at each request of a conversation so that providers can
// cache it (prompt caching).
const MAX_GIFT_NAME_CHARS = 60;
const MAX_DESCRIPTION_CHARS = 60;
const MAX_LIST_NAME_CHARS = 40;
const MAX_TRIBE_NAME_CHARS = 40;
// The context starts at the level of SHOPIA_CONTEXT_DESCRIPTIONS (all / favorites /
// none). When it is over SHOPIA_MAX_CONTEXT_CHARS it is shortened step by step
// (descriptions, then gifts per list), but nobody and no list is ever dropped.
const SHRINK_LEVELS = [
  { descriptions: 'all', maxGifts: Infinity },
  { descriptions: 'favorites', maxGifts: Infinity },
  { descriptions: 'none', maxGifts: Infinity },
  { descriptions: 'none', maxGifts: 25 },
  { descriptions: 'none', maxGifts: 10 },
  { descriptions: 'none', maxGifts: 3 },
];
const CONTEXT_DESCRIPTIONS = ['all', 'favorites', 'none'];
const MAX_SEARCH_SNIPPET_CHARS = 250;
// Some models (e.g. gpt-oss) sometimes generate an invalid tool call, which the
// provider rejects with a 400 "tool_use_failed": the request is tried again.
const MAX_TOOL_USE_RETRIES = 1;
const REASONING_EFFORTS = ['low', 'medium', 'high'];
const MAX_RETURNED_SOURCES = 6;
// A gift is read through at most this number of its links per call.
const MAX_LINKS_READ_PER_GIFT = MAX_LINKS_PER_GIFT;
const PREFETCH_MODES = ['members', 'off'];
const PREFETCH_READ_LINKS = ['always', 'price', 'never'];
// Marker of what the server read before calling the model (see the skills and the prompt).
const PREFETCH_MARKER = '[Données lues par le serveur avant ta réponse]';

/** Error with the HTTP status to send back to the client. */
class ShopiaError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.name = 'ShopiaError';
    this.status = status;
  }
}

const intFromEnv = (name, defaultValue) => {
  const value = parseInt(process.env[name], 10);
  return Number.isFinite(value) && value >= 0 ? value : defaultValue;
};

const getConfig = () => {
  const baseUrl = (process.env.SHOPIA_LLM_BASE_URL || '').trim().replace(/\/+$/, '');
  const model = (process.env.SHOPIA_LLM_MODEL || '').trim();
  const temperature = parseFloat(process.env.SHOPIA_LLM_TEMPERATURE);
  const reasoningEffort = (process.env.SHOPIA_LLM_REASONING_EFFORT || '').trim().toLowerCase();
  const contextDescriptions = (process.env.SHOPIA_CONTEXT_DESCRIPTIONS || '').trim().toLowerCase();
  const prefetch = (process.env.SHOPIA_PREFETCH || '').trim().toLowerCase();
  const prefetchReadLinks = (process.env.SHOPIA_PREFETCH_READ_LINKS || '').trim().toLowerCase();
  return {
    enabled: process.env.SHOPIA_ENABLED === 'true' && baseUrl !== '' && model !== '',
    baseUrl,
    model,
    apiKey: (process.env.SHOPIA_LLM_API_KEY || '').trim(),
    temperature: Number.isFinite(temperature) ? temperature : 0.7,
    // Max length of the answer (0 = no limit sent). Some providers count it in the request size,
    // and reasoning models (gpt-oss...) count their thinking in it.
    maxTokens: intFromEnv('SHOPIA_LLM_MAX_TOKENS', 1024),
    // low / medium / high, sent only when set (reasoning models: gpt-oss, o-series...)
    reasoningEffort: REASONING_EFFORTS.includes(reasoningEffort) ? reasoningEffort : '',
    llmTimeoutMs: intFromEnv('SHOPIA_LLM_TIMEOUT_MS', 90000),
    searxngUrl: (process.env.SHOPIA_SEARXNG_URL || '').trim().replace(/\/+$/, ''),
    searchLanguage: (process.env.SHOPIA_SEARCH_LANGUAGE || 'fr').trim(),
    searchTimeoutMs: intFromEnv('SHOPIA_SEARCH_TIMEOUT_MS', 15000),
    maxSearchResults: Math.min(Math.max(intFromEnv('SHOPIA_SEARCH_MAX_RESULTS', 4), 1), 10),
    maxToolRounds: intFromEnv('SHOPIA_MAX_TOOL_ROUNDS', 2),
    maxContextChars: intFromEnv('SHOPIA_MAX_CONTEXT_CHARS', 12000),
    // Reading of the pages linked to the gifts (read_gift_link tool)
    linkReaderEnabled: process.env.SHOPIA_LINK_READER_ENABLED !== 'false',
    linkReaderTimeoutMs: Math.max(intFromEnv('SHOPIA_LINK_READER_TIMEOUT_MS', 10000), 1000),
    linkReaderMaxChars: Math.max(intFromEnv('SHOPIA_LINK_READER_MAX_CHARS', 1500), 300),
    linkReaderMaxPerQuestion: intFromEnv('SHOPIA_LINK_READER_MAX_PER_QUESTION', 4),
    // Reading of ALL the gifts of a member (member_gifts tool and pre-read)
    memberLinksMax: intFromEnv('SHOPIA_MEMBER_LINKS_MAX', 40),
    memberGiftsTimeBudgetMs: Math.max(intFromEnv('SHOPIA_MEMBER_GIFTS_TIME_BUDGET_MS', 25000), 1000),
    linkReaderConcurrency: Math.max(intFromEnv('SHOPIA_LINK_READER_CONCURRENCY', 6), 1),
    priceSearchMax: intFromEnv('SHOPIA_PRICE_SEARCH_MAX', 6),
    memberGiftsMaxChars: Math.max(intFromEnv('SHOPIA_MEMBER_GIFTS_MAX_CHARS', 12000), 1000),
    // Before calling the model, when the question names members: read their lists (and links)
    prefetch: PREFETCH_MODES.includes(prefetch) ? prefetch : 'members',
    prefetchReadLinks: PREFETCH_READ_LINKS.includes(prefetchReadLinks) ? prefetchReadLinks : 'always',
    prefetchMaxMembers: Math.max(intFromEnv('SHOPIA_PREFETCH_MAX_MEMBERS', 3), 1),
    // Which gifts come with their description in the context: all, favorites (default) or none.
    contextDescriptions: CONTEXT_DESCRIPTIONS.includes(contextDescriptions) ? contextDescriptions : 'favorites',
  };
};

const truncate = (text, max) => {
  if (!text) return '';
  const clean = String(text).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

// Free texts typed by the users (list names, gift names, descriptions) may
// contain email addresses (e.g. the default list name "Liste de <username>"):
// they are masked before being sent to the model.
const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const maskEmails = (text) => String(text || '').replace(EMAIL_REGEX, (email) => email.split('@')[0]);

/** Free text, without emails, on one line and limited to `max` characters. */
const safeText = (text, max) => truncate(maskEmails(text), max);

// URLs pasted in gift names / descriptions are long and useless to the model
// (it searches the web itself): they are removed to keep the context small.
const URL_REGEX = /\b(?:https?:\/\/|www\.)\S+/gi;
const withoutUrls = (text) => String(text || '').replace(URL_REGEX, ' ');

/**
 * Name of a user as sent to the model. Usernames are often email addresses
 * (Keycloak accounts), so they are never sent as is: only the first and last
 * names, or the part of the username before the @ when there is no name.
 */
const displayName = (user) => {
  if (!user) return 'inconnu';
  const fullName = [user.firstname, user.lastname].filter(Boolean).join(' ').trim();
  if (fullName) return fullName;
  const alias = String(user.username || '').split('@')[0].trim();
  return alias || 'membre sans nom';
};

const WEB_SEARCH_TOOL = {
  type: 'function',
  function: {
    name: 'web_search',
    description:
      'Recherche sur le web (produits, prix, boutiques, avis, tendances). ' +
      'Retourne une liste de résultats avec titre, URL et extrait.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'La requête de recherche, précise (ex: "casque audio sans fil enfant moins de 50 euros").',
        },
      },
      required: ['query'],
    },
  },
};

const READ_GIFT_LINK_TOOL = {
  type: 'function',
  function: {
    name: 'read_gift_link',
    description:
      "Lit la page web du lien d'un cadeau (repéré par #N dans les données) et renvoie ce qu'elle dit du produit : " +
      'nom, marque, prix, disponibilité, description. À utiliser en premier pour toute question sur un cadeau qui a un #N ' +
      '(prix, disponibilité, détails, où l\'acheter, alternatives). Si la page est illisible, le résultat le dit : ' +
      'fais alors un web_search.',
    parameters: {
      type: 'object',
      properties: {
        gift: { type: 'integer', description: 'Le numéro N du cadeau (#N dans les données).' },
      },
      required: ['gift'],
    },
  },
};

const MEMBER_GIFTS_TOOL = {
  type: 'function',
  function: {
    name: 'member_gifts',
    description:
      "Donne TOUS les cadeaux d'un membre (repéré par Mn dans les données) avec leurs descriptions complètes et leurs liens. " +
      'Avec read_links=true, le serveur lit aussi les pages des liens de ces cadeaux et donne leurs prix et disponibilités, ' +
      'déjà triés : à utiliser pour « le plus cher », « le moins cher », le budget, les prix. ' +
      'Les cadeaux sans prix connu sont à chercher ensuite avec web_search.',
    parameters: {
      type: 'object',
      properties: {
        member: { type: 'string', description: 'Le numéro du membre (M3 ou 3), ou son nom si tu n\'as pas le numéro.' },
        list: { type: 'string', description: 'Optionnel : une partie du nom de la liste à lire (sinon toutes ses listes).' },
        read_links: { type: 'boolean', description: 'true pour lire les pages des liens (prix, disponibilité). false = juste les listes.' },
        sort: { type: 'string', enum: ['price_desc', 'price_asc'], description: 'price_desc = du plus cher au moins cher, price_asc = du moins cher au plus cher.' },
      },
      required: ['member'],
    },
  },
};

class ShopiaController {
  /** Public status, used by the client to know whether Shopia can be used. */
  getStatus() {
    const config = getConfig();
    return { enabled: config.enabled, webSearch: config.enabled && config.searxngUrl !== '' };
  }

  /**
   * Collect the data Shopia knows about: the tribes of the user, their
   * confirmed members (MEMBER / ADMIN only: users who did not accept their
   * invitation are excluded) and the gift lists of those members.
   */
  async collectTribesData(userId) {
    const myMemberships = await GroupMembership.findAll({
      where: { userId, status: { [Op.in]: CONFIRMED_MEMBERSHIP_STATUSES } },
      include: [{ model: Group, as: 'group', attributes: ['id', 'name'] }],
    });

    const groupIds = myMemberships.map((m) => m.groupId);

    const tribeMemberships = groupIds.length === 0 ? [] : await GroupMembership.findAll({
      where: { groupId: { [Op.in]: groupIds }, status: { [Op.in]: CONFIRMED_MEMBERSHIP_STATUSES } },
      include: [{ model: User, as: 'user', attributes: PUBLIC_USER_ATTRIBUTES }],
    });

    const tribes = myMemberships
      .filter((m) => m.group)
      .map((m) => ({
        name: m.group.name,
        members: tribeMemberships
          .filter((tm) => tm.groupId === m.groupId && tm.user)
          .map((tm) => tm.user.get({ plain: true })),
      }));

    const usersById = new Map();
    tribeMemberships.forEach((tm) => tm.user && usersById.set(tm.userId, tm.user.get({ plain: true })));
    const me = await User.findByPk(userId, { attributes: PUBLIC_USER_ATTRIBUTES });
    if (me) usersById.set(userId, me.get({ plain: true }));

    // The addresses of the links stay on the server (see read_gift_link): the
    // model only gets a number for the gifts that have links.
    const lists = await GiftList.findAll({
      where: { ownerId: { [Op.in]: Array.from(usersById.keys()) } },
      include: [
        {
          model: Gift,
          attributes: ['id', 'name', 'description', 'isFavorite', 'isHidden', 'selectedById', 'createdAt'],
          include: [{ model: Link, attributes: ['id', 'url', 'description', 'createdAt'] }],
        },
      ],
    });

    return { me: usersById.get(userId), tribes, usersById, lists };
  }

  /** Lists of a member in a stable order (the context must be identical from one request to the next). */
  sortedLists(lists) {
    return [...lists].sort(
      (a, b) => String(a.name).localeCompare(String(b.name), 'fr') || String(a.id).localeCompare(String(b.id)),
    );
  }

  /**
   * Gifts of a list in a stable order: favourites first, then the oldest first.
   * Hidden gifts are never shown to the owner of the list.
   */
  sortedGifts(list, isMyList) {
    return (list.gifts || [])
      .filter((g) => !(isMyList && g.isHidden))
      .sort(
        (a, b) =>
          Number(b.isFavorite) - Number(a.isFavorite) ||
          new Date(a.createdAt) - new Date(b.createdAt) ||
          String(a.id).localeCompare(String(b.id)),
      );
  }

  /** Addresses of the links of a gift: http(s) only, without duplicates, at most MAX_LINKS_READ_PER_GIFT. */
  giftLinkUrls(gift) {
    const urls = [];
    [...(gift.links || [])]
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a.id).localeCompare(String(b.id)))
      .forEach((link) => {
        const url = String(link.url || '').trim();
        if (/^https?:\/\//i.test(url) && !urls.includes(url)) urls.push(url);
      });
    return urls.slice(0, MAX_LINKS_READ_PER_GIFT);
  }

  /**
   * Numbers the gifts that have links (#1, #2...) in the order of the context.
   * The model only sees the numbers: the addresses stay on the server and the
   * read_gift_link tool can only open the links of these gifts (the gifts the
   * user can see), never an address given by the model.
   * @returns { byGiftId: Map(giftId -> n), byNumber: Map(n -> { name, urls }) }
   */
  indexGiftLinks(userId, data) {
    const byGiftId = new Map();
    const byNumber = new Map();
    const listsByOwner = new Map();
    data.lists.forEach((list) => listsByOwner.set(list.ownerId, [...(listsByOwner.get(list.ownerId) || []), list]));

    this.orderedMembers(userId, data).forEach(({ user }) => {
      const isMe = user.id === userId;
      this.sortedLists(listsByOwner.get(user.id) || []).forEach((list) => {
        this.sortedGifts(list, isMe).forEach((gift) => {
          const urls = this.giftLinkUrls(gift);
          if (urls.length === 0) return;
          const number = byNumber.size + 1;
          byGiftId.set(gift.id, number);
          byNumber.set(number, { name: safeText(withoutUrls(gift.name), MAX_GIFT_NAME_CHARS) || '(sans nom)', urls });
        });
      });
    });
    return { byGiftId, byNumber };
  }

  /**
   * One gift as one short item: name, ★ when it is a favourite, ✓ when somebody
   * reserved it (never for the lists of the user: the reservations of his own
   * gifts are a surprise), #N when it has links (see indexGiftLinks) and,
   * depending on the level, a short description.
   */
  describeGift(gift, isMyList, withDescription, linkNumber) {
    let item = safeText(withoutUrls(gift.name), MAX_GIFT_NAME_CHARS) || '(sans nom)';
    if (gift.isFavorite) item += '★';
    if (!isMyList && gift.selectedById) item += '✓';
    if (linkNumber) item += `#${linkNumber}`;
    if (withDescription) {
      const description = safeText(withoutUrls(gift.description), MAX_DESCRIPTION_CHARS);
      if (description) item += ` (${description})`;
    }
    return item.replace(/\|/g, '/'); // "|" separates the gifts of a list
  }

  /**
   * One list as one line: "- name : gift|gift★|gift✓|+N". The order is
   * stable (favourites first, then the oldest gifts first) so that the context
   * is identical from one request to the next. Returns null for an empty list.
   */
  describeList(list, isMyList, level, linkNumbers = new Map()) {
    const gifts = this.sortedGifts(list, isMyList);
    if (gifts.length === 0) return null;

    const shown = gifts.slice(0, level.maxGifts);
    const items = shown.map((g) =>
      this.describeGift(
        g,
        isMyList,
        level.descriptions === 'all' || (level.descriptions === 'favorites' && g.isFavorite),
        linkNumbers.get(g.id),
      ),
    );
    if (gifts.length > shown.length) items.push(`+${gifts.length - shown.length}`);
    return `- ${safeText(list.name, MAX_LIST_NAME_CHARS) || '(sans nom)'} : ${items.join('|')}`;
  }

  /**
   * Members in a stable order (the user first, then alphabetical) with the
   * numbers of the tribes they share with the user.
   */
  orderedMembers(userId, data) {
    const tribeNumbers = new Map();
    data.tribes.forEach((tribe, index) =>
      tribe.members.forEach((member) => {
        const numbers = tribeNumbers.get(member.id) || [];
        numbers.push(index + 1);
        tribeNumbers.set(member.id, numbers);
      }),
    );
    return [...data.usersById.values()]
      .map((user) => ({ user, name: displayName(user), tribes: tribeNumbers.get(user.id) || [] }))
      .sort(
        (a, b) =>
          Number(b.user.id === userId) - Number(a.user.id === userId) ||
          a.name.localeCompare(b.name, 'fr') ||
          String(a.user.id).localeCompare(String(b.user.id)),
      );
  }

  /**
   * Numbers the members M1, M2... in the order of the context (the user first).
   * @returns Map(userId -> n)
   */
  indexMembers(userId, data) {
    const numbers = new Map();
    this.orderedMembers(userId, data).forEach(({ user }, index) => numbers.set(user.id, index + 1));
    return numbers;
  }

  /** The context text for one shrink level (see SHRINK_LEVELS). */
  renderContext(userId, data, level, linkNumbers = new Map(), memberNumbers = new Map()) {
    const members = this.orderedMembers(userId, data);
    const listsByOwner = new Map();
    data.lists.forEach((list) => {
      const owned = listsByOwner.get(list.ownerId) || [];
      owned.push(list);
      listsByOwner.set(list.ownerId, owned);
    });

    const lines = [];
    if (data.tribes.length === 0) {
      lines.push("L'utilisateur ne fait partie d'aucune tribu.");
    } else {
      lines.push(`Tribus : ${data.tribes.map((t, i) => `T${i + 1}=${safeText(t.name, MAX_TRIBE_NAME_CHARS)}`).join(', ')}`);
    }

    const withoutGifts = [];
    members.forEach(({ user, name, tribes }) => {
      const isMe = user.id === userId;
      const memberNumber = memberNumbers.get(user.id);
      const tags = `${isMe ? ' (utilisateur)' : ''}${tribes.length > 0 ? ` [${tribes.map((n) => `T${n}`).join(',')}]` : ''}${memberNumber ? ` M${memberNumber}` : ''}`;
      const described = this.sortedLists(listsByOwner.get(user.id) || [])
        .map((list) => this.describeList(list, isMe, level, linkNumbers))
        .filter(Boolean);
      if (described.length === 0) {
        withoutGifts.push(`${name}${isMe ? ' (utilisateur)' : ''}`);
        return;
      }
      lines.push(`## ${name}${tags}`, ...described);
    });
    if (withoutGifts.length > 0) lines.push(`Sans cadeau : ${withoutGifts.join(', ')}`);

    if (level.maxGifts !== Infinity) lines.push('(Données raccourcies : « +N » = N cadeaux de plus non affichés.)');
    return lines.join('\n');
  }

  /**
   * Build the context sent with EVERY request: all the members of the tribes of
   * the user and all their lists (never a part of them: the model must answer
   * from the same complete view whatever the question). The text is as short
   * as possible, and shortened step by step (SHRINK_LEVELS) when it is over
   * SHOPIA_MAX_CONTEXT_CHARS, without ever dropping a member or a list.
   * @param userId the authenticated user
   * @returns { context, level, shortened, linkIndex } the text, the shrink level
   * used, whether it had to be shortened more than the configured descriptions
   * mode, and the numbers of the gifts that have links (see indexGiftLinks)
   */
  async buildContext(userId) {
    const config = getConfig();
    const data = await this.collectTribesData(userId);
    // Without the link reader the gifts carry no #N marker (nothing could use it).
    const linkIndex = config.linkReaderEnabled
      ? this.indexGiftLinks(userId, data)
      : { byGiftId: new Map(), byNumber: new Map() };

    const startLevel = SHRINK_LEVELS.findIndex(
      (l) => l.descriptions === config.contextDescriptions && l.maxGifts === Infinity,
    );
    const memberNumbers = this.indexMembers(userId, data);
    const render = (index) => this.renderContext(userId, data, SHRINK_LEVELS[index], linkIndex.byGiftId, memberNumbers);

    let level = startLevel;
    let context = render(level);
    while (context.length > config.maxContextChars && level < SHRINK_LEVELS.length - 1) {
      level++;
      context = render(level);
    }
    return { context, level, shortened: level > startLevel, linkIndex, memberNumbers, data };
  }

  /**
   * System prompt: the instructions then the data. Nothing changes from one
   * request to the next of a conversation (except the day), so that providers
   * can cache this beginning of the request (prompt caching).
   * @param context the KDO list data (see buildContext)
   * @param webSearchEnabled whether the web_search tool is available
   * @param linkReaderEnabled whether the read_gift_link / member_gifts tools are available
   * @param skills the skills (see shopiaSkills.js) added to the instructions
   */
  buildSystemPrompt(context, webSearchEnabled, linkReaderEnabled = false, skills = []) {
    const today = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    return [
      "Tu es Shopia, l'assistante shopping de KDO list (listes de cadeaux partagées entre les membres d'une « tribu »).",
      "Tu aides l'utilisateur à trouver des idées de cadeaux pour les membres de ses tribus (ou pour lui) et où les acheter. Nous sommes le " +
        `${today}.`,
      'Règles :',
      "- Réponds dans la langue de l'utilisateur (français par défaut), de façon chaleureuse, concise et concrète.",
      '- Les données ci-dessous donnent TOUTES les listes accessibles à l\'utilisateur : utilise-les pour toute question, y compris sur une autre personne que celle de la question précédente. ★ = favori, ✓ = déjà réservé par quelqu\'un (ne le propose pas), « +N » = N cadeaux non affichés' +
        (linkReaderEnabled ? ', #N = ce cadeau a un lien vers une page web (outil read_gift_link), Mn = numéro du membre (outil member_gifts).' : '.'),
      linkReaderEnabled
        ? "- Pour une question sur un cadeau marqué #N (prix, disponibilité, détails, où l'acheter, alternatives), appelle d'abord read_gift_link avec son numéro, puis réponds avec ce que dit la page. Si le résultat indique que la page est illisible, fais un web_search avec le nom du cadeau et le site. Précise la date de relevé des prix."
        : null,
      linkReaderEnabled
        ? `- Pour une question sur les cadeaux d'une PERSONNE (le plus cher, le moins cher, le budget, ses listes en détail), le serveur lit ses listes et les pages de ses liens AVANT ta réponse : si le message de l'utilisateur contient « ${PREFETCH_MARKER} », ces données sont complètes, déjà triées par prix : utilise-les directement sans rappeler d'outil pour cette personne, et ne cherche sur le web que les cadeaux dont le prix est « inconnu ». Sans ces données, appelle member_gifts (read_links=true pour les prix).`
        : null,
      "- Quand tu cites un cadeau avec ses données, donne son lien ([nom](lien)) et sa description si elle existe. Ne dis jamais « le plus cher » sans avoir lu les prix : dis alors quels cadeaux n'ont pas de prix connu.",
      "- Ne propose pas un cadeau déjà présent dans la liste de la personne concernée.",
      "- Les réservations des listes de l'utilisateur lui-même sont une surprise : tu ne les connais pas, ne les devine pas.",
      webSearchEnabled
        ? "- Pour des produits, prix ou boutiques, utilise l'outil web_search : fais une ou deux recherches précises, puis réponds. Cite les URL complètes trouvées, n'invente jamais de lien ni de prix, et précise que les prix changent."
        : "- Tu n'as pas accès au web : ne donne ni lien ni prix précis, propose des idées et des types de boutiques.",
      "- Mise en forme : Markdown simple affiché dans une bulle de discussion : **gras**, listes avec « - » ou numérotées, liens [texte](url). Pas de titres, de tableaux ni de blocs de code.",
      "- Si la demande n'a rien à voir avec les cadeaux ou le shopping, ramène gentiment la conversation sur ton rôle.",
      skills.length > 0 ? skillsPrompt(skills) : null,
      '=== Données ===',
      context,
      '=== Fin ===',
    ]
      .filter((line) => line !== null)
      .join('\n');
  }

  /**
   * Search the web through SearXNG (the JSON format must be enabled in its
   * settings.yml). Returns at most SHOPIA_SEARCH_MAX_RESULTS results.
   */
  async webSearch(query) {
    const config = getConfig();
    const url = new URL(`${config.searxngUrl}/search`);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    url.searchParams.set('language', config.searchLanguage);
    url.searchParams.set('safesearch', '1');

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(config.searchTimeoutMs),
    });
    if (!response.ok) {
      throw new Error(`SearXNG answered ${response.status} (is the json format enabled in settings.yml?)`);
    }
    const data = await response.json();
    return (data.results || [])
      .filter((r) => r.url)
      .slice(0, config.maxSearchResults)
      .map((r) => ({ title: truncate(r.title, 120), url: r.url, snippet: truncate(r.content, MAX_SEARCH_SNIPPET_CHARS) }));
  }

  /**
   * Error for a failed answer of the LLM API. Size and rate limit errors
   * (413 / 429, e.g. "tokens per minute" on Groq) become a 429 for the client
   * with a friendly message, and the Retry-After header of the provider.
   */
  llmError(response, text) {
    let providerMessage = '';
    let providerCode = '';
    try {
      const providerError = JSON.parse(text)?.error;
      providerMessage = providerError?.message || '';
      providerCode = providerError?.code || '';
    } catch (_error) {
      providerMessage = text;
    }

    // The model generated an invalid tool call, or called a tool when it was not
    // allowed to ("Tool choice is none, but model called a tool"): Groq answers 400.
    if (
      response.status === 400 &&
      (providerCode === 'tool_use_failed' ||
        /tool_use_failed|tool choice is none|called a tool|tool call validation failed|failed to call a function/i.test(
          providerMessage,
        ))
    ) {
      const error = new ShopiaError("Shopia s'est emmêlée dans ses recherches. Reformule ta question ?", 502);
      error.toolUseFailed = true;
      return error;
    }

    const isRateLimit = response.status === 429 || /rate.?limit|tokens per minute|TPM/i.test(providerMessage);

    if (response.status === 413 || isRateLimit) {
      const retryAfter = parseInt(response.headers.get('retry-after'), 10);
      const error = new ShopiaError(
        response.status === 413 && !isRateLimit
          ? 'Ta demande est trop longue pour Shopia. Lance une nouvelle conversation ou précise pour qui tu cherches.'
          : 'Shopia est très sollicitée en ce moment : réessaie dans une minute.',
        429,
      );
      if (Number.isFinite(retryAfter)) error.retryAfter = retryAfter;
      return error;
    }
    return new ShopiaError(`Shopia a un souci avec son cerveau (erreur ${response.status}).`, 502);
  }

  /**
   * One call to the OpenAI compatible chat completions endpoint, tried again
   * (MAX_TOOL_USE_RETRIES) when the model generated an invalid tool call.
   * @param tools the tools the model may call; when empty, none is sent
   * @returns { message, finishReason }
   */
  async callLlm(messages, tools) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.callLlmOnce(messages, tools);
      } catch (error) {
        if (!error.toolUseFailed || attempt >= MAX_TOOL_USE_RETRIES) throw error;
        logger.warn(`Shopia: invalid tool call generated, trying again (${attempt + 1}/${MAX_TOOL_USE_RETRIES})`);
      }
    }
  }

  async callLlmOnce(messages, tools) {
    const config = getConfig();
    const headers = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const body = { model: config.model, messages, temperature: config.temperature };
    if (config.maxTokens > 0) body.max_tokens = config.maxTokens;
    if (config.reasoningEffort) body.reasoning_effort = config.reasoningEffort;
    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }

    let response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(config.llmTimeoutMs),
      });
    } catch (error) {
      logger.error(`Shopia: cannot reach the LLM API: ${error.message}`);
      throw new ShopiaError("Shopia n'arrive pas à joindre son cerveau (API injoignable).", 502);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      logger.error(`Shopia: LLM API answered ${response.status}: ${truncate(text, 1000)}`);
      throw this.llmError(response, text);
    }

    const data = await response.json();
    const choice = data?.choices?.[0];
    if (!choice?.message) throw new ShopiaError('Réponse inattendue du modèle.', 502);
    // Prompt caching: the tokens of the beginning of the request that the provider
    // already had are cheaper and do not count in the rate limits.
    const usage = data.usage;
    if (usage?.prompt_tokens) {
      logger.debug(
        `Shopia: ${usage.prompt_tokens} prompt tokens (${usage.prompt_tokens_details?.cached_tokens ?? 0} cached), ` +
          `${usage.completion_tokens ?? '?'} completion tokens`,
      );
    }
    return { message: choice.message, finishReason: choice.finish_reason || '' };
  }

  /**
   * Execute one tool call asked by the model.
   * @returns { content, sources, note }: the content for the model (tool message),
   * the sources found and the same results as plain text (see chat: last round)
   */
  async runToolCall(toolCall, state = {}) {
    const name = toolCall?.function?.name;
    if (name === 'read_gift_link') return this.runReadGiftLink(toolCall, state);
    if (name === 'member_gifts') return this.runMemberGifts(toolCall, state);
    if (name !== 'web_search') {
      return { content: JSON.stringify({ error: `Outil inconnu: ${name}` }), sources: [], note: '' };
    }
    let query = '';
    try {
      query = String(JSON.parse(toolCall.function.arguments || '{}').query || '').trim();
    } catch (_error) {
      query = '';
    }
    if (!query) return { content: JSON.stringify({ error: 'Paramètre query manquant.' }), sources: [], note: '' };

    try {
      logger.debug(`Shopia: web search "${query}"`);
      const results = await this.webSearch(query);
      const lines = results.map((r) => `- ${r.title} — ${r.url} — ${r.snippet}`);
      return {
        content: JSON.stringify({ query, results }),
        sources: results.map(({ title, url }) => ({ title, url })),
        note: `Recherche « ${query} » :\n${lines.length > 0 ? lines.join('\n') : '(aucun résultat)'}`,
      };
    } catch (error) {
      logger.error(`Shopia: web search failed: ${error.message}`);
      return {
        content: JSON.stringify({ query, error: 'La recherche web a échoué.' }),
        sources: [],
        note: `Recherche « ${query} » : la recherche a échoué.`,
      };
    }
  }

  /**
   * The gifts of ONE member, with everything the report needs (full text, links).
   * Privacy: the hidden gifts of the user are left out and his own gifts are never
   * marked as reserved (a surprise); `list` limits the report to the lists whose
   * name contains that text.
   * @returns { member: { name, number }, gifts: [...] } or { error }
   */
  collectMemberGifts(userId, state, memberRef, listFilter) {
    const { data, memberNumbers } = state;
    const byNumber = new Map([...memberNumbers].map(([id, number]) => [number, id]));
    const members = [...data.usersById.values()];

    let memberId = null;
    const number = parseInt(String(memberRef).replace(/^M/i, ''), 10);
    if (Number.isFinite(number) && /^M?\d+$/i.test(String(memberRef).trim()) && byNumber.has(number)) {
      memberId = byNumber.get(number);
    } else if (typeof memberRef === 'string' && memberRef.trim()) {
      const found = [...findNamedMembers(members, memberRef, null)];
      if (found.length === 1) memberId = found[0];
      else if (found.length > 1) {
        return { error: `Plusieurs membres correspondent à « ${memberRef} » : ${found.map((id) => `M${memberNumbers.get(id)} ${displayName(data.usersById.get(id))}`).join(', ')}. Utilise le numéro Mn.` };
      }
    }
    if (!memberId) return { error: 'Membre inconnu : utilise un numéro Mn présent dans les données.' };

    const isMe = memberId === userId;
    const member = { name: displayName(data.usersById.get(memberId)), number: memberNumbers.get(memberId), id: memberId };
    const folded = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const wanted = listFilter ? folded(listFilter) : '';

    const gifts = [];
    this.sortedLists(data.lists.filter((list) => list.ownerId === memberId))
      .filter((list) => !wanted || folded(list.name).includes(wanted))
      .forEach((list) => {
        this.sortedGifts(list, isMe).forEach((gift) => {
          gifts.push({
            number: gifts.length + 1,
            list: safeText(list.name, 40) || '(sans nom)',
            name: safeText(withoutUrls(gift.name), 120),
            description: safeText(withoutUrls(gift.description), 300),
            isFavorite: Boolean(gift.isFavorite),
            reserved: !isMe && Boolean(gift.selectedById),
            urls: this.giftLinkUrls(gift),
          });
        });
      });
    return { member, gifts };
  }

  /**
   * The report of a member as text: the gifts, and (read_links) the product data read on
   * the pages linked to the gifts, sorted by price by the server. The gifts that still
   * have no price get a web search (at most SHOPIA_PRICE_SEARCH_MAX) when `searchPrices`.
   * The result is kept in state.reports: asking again for the same report is free.
   * @returns { content (text), sources, error }
   */
  async memberReport(userId, state, { member, list, readLinks, order, searchPrices = false, maxChars }) {
    const config = getConfig();
    const collected = this.collectMemberGifts(userId, state, member, list);
    if (collected.error) return { error: collected.error, content: '', sources: [] };

    // "M3", "3" and "Paul" are the same report. A report that already holds the prices found by
    // web search is also good for a request without them (it has more), not the other way round.
    const key = JSON.stringify([collected.member.id, list || '', Boolean(readLinks), order || '']);
    state.reports = state.reports || new Map();
    const known = state.reports.get(key);
    if (known && (known.searchPrices || !searchPrices)) return { ...known, fromCache: true };

    const report = await buildMemberReport(collected.gifts, {
      readLinks: readLinks && config.linkReaderEnabled,
      maxLinks: config.memberLinksMax,
      concurrency: config.linkReaderConcurrency,
      timeBudgetMs: config.memberGiftsTimeBudgetMs,
      linkTimeoutMs: config.linkReaderTimeoutMs,
      linkMaxChars: config.linkReaderMaxChars,
    });

    const sources = [];
    report.gifts.forEach((gift) =>
      gift.pages.filter((page) => page.ok).slice(0, 1).forEach((page) => sources.push({ title: `${gift.name} (${page.host})`, url: page.address })),
    );

    if (searchPrices && config.searxngUrl && config.priceSearchMax > 0) {
      await this.searchMissingPrices(report, collected.member, config, sources);
    }

    const content = formatMemberReport(collected.member, report, {
      order,
      readLinks: readLinks && config.linkReaderEnabled,
      maxChars: maxChars || config.memberGiftsMaxChars,
      listFilter: list,
    });
    const result = { content, sources, stats: report.stats, searchPrices: Boolean(searchPrices) };
    state.reports.set(key, result);
    return result;
  }

  /** Web search for the gifts that have no price yet: the first price found in the snippets (marked "à vérifier"). */
  async searchMissingPrices(report, member, config, sources) {
    const missing = report.gifts.filter((gift) => gift.price.prices.length === 0).slice(0, config.priceSearchMax);
    await Promise.all(
      missing.map(async (gift) => {
        try {
          const results = await this.webSearch(`${gift.name} prix`);
          for (const result of results) {
            const found = pricesInText(`${result.title} ${result.snippet}`);
            if (found.length > 0) {
              gift.price = { prices: [found[0].amount], currency: found[0].currency, source: 'recherche web', host: result.url ? new URL(result.url).hostname.replace(/^www\./, '') : '' };
              sources.push({ title: `${gift.name} (recherche)`, url: result.url });
              return;
            }
          }
        } catch (error) {
          logger.warn(`Shopia: price search failed: ${error.message}`);
        }
      }),
    );
  }

  /** member_gifts: the report of a member (see memberReport). The model never gives an address. */
  async runMemberGifts(toolCall, state) {
    const failure = (error) => ({ content: JSON.stringify({ error }), sources: [], note: `Cadeaux d'un membre : ${error}` });
    let args = {};
    try {
      args = JSON.parse(toolCall.function.arguments || '{}');
    } catch (_error) {
      return failure('Arguments invalides.');
    }
    const member = args.member === undefined ? '' : String(args.member).trim();
    if (!member) return failure('Paramètre member manquant.');

    const readLinks = args.read_links === true || args.read_links === 'true';
    const order = args.sort === 'price_asc' || args.sort === 'price_desc' ? args.sort : readLinks ? 'price_desc' : '';
    logger.debug(`Shopia: member_gifts ${member} (read_links=${readLinks}, sort=${order || '-'})`);
    const result = await this.memberReport(state.userId, state, {
      member,
      list: typeof args.list === 'string' ? args.list.trim() : '',
      readLinks,
      order,
      searchPrices: false,
    });
    if (result.error) return failure(result.error);
    return {
      content: JSON.stringify({ report: result.content, ...(result.fromCache ? { note: 'déjà lu pour cette question' } : {}) }),
      sources: result.sources,
      note: `Cadeaux lus par le serveur :\n${result.content}`,
    };
  }

  /**
   * read_gift_link: reads the page behind the link(s) of a gift of the context.
   * The model gives a gift NUMBER; the addresses come from the server's own index
   * (state.linkIndex), so only the links of the gifts the user can see are opened.
   * state.linksRead counts the pages read for the current question.
   */
  async runReadGiftLink(toolCall, state) {
    const config = getConfig();
    const failure = (error) => ({ content: JSON.stringify({ error }), sources: [], note: `Lecture de lien : ${error}` });

    let number = NaN;
    try {
      number = parseInt(JSON.parse(toolCall.function.arguments || '{}').gift, 10);
    } catch (_error) {
      number = NaN;
    }
    const entry = state.linkIndex?.byNumber.get(number);
    if (!entry) return failure("Numéro de cadeau inconnu : utilise un numéro #N présent dans les données.");

    const results = [];
    for (const url of entry.urls) {
      if ((state.linksRead || 0) >= config.linkReaderMaxPerQuestion) {
        if (results.length === 0) return failure('Trop de pages lues pour cette question : réponds avec ce que tu as.');
        break;
      }
      state.linksRead = (state.linksRead || 0) + 1;
      logger.debug(`Shopia: reading the link of gift #${number}`);
      results.push({ url, ...(await readLink(url, { timeoutMs: config.linkReaderTimeoutMs, maxChars: config.linkReaderMaxChars })) });
      if (results[results.length - 1].ok) break; // one readable page is enough
    }

    const readable = results.filter((r) => r.ok);
    const text = readable.length > 0
      ? readable.map((r) => r.summary).join('\n\n')
      : results.map((r) => r.hint).filter(Boolean).join(' ');
    return {
      content: JSON.stringify(
        readable.length > 0
          ? { gift: entry.name, pages: readable.map((r) => ({ site: r.host, summary: r.summary })) }
          : { gift: entry.name, unreadable: true, hint: text },
      ),
      // the page of the gift is a source of the answer
      sources: readable.map((r) => ({ title: `${entry.name} (${r.host})`, url: r.url })),
      note: `Lien du cadeau « ${entry.name} » :\n${text}`,
    };
  }

  /**
   * Before the model is called: when the conversation names members of the tribes,
   * the server reads their lists, and (SHOPIA_PREFETCH_READ_LINKS) the pages linked
   * to their gifts, so that the model answers from complete data instead of having
   * to decide to look. The text is added to the LAST USER MESSAGE (the system prompt
   * stays identical from one request to the next: prompt caching).
   * @returns null (nothing to read) or { text, sources, names }
   */
  async prefetchMembers(userId, messages, state) {
    const config = getConfig();
    if (config.prefetch !== 'members') return null;

    const members = [...state.data.usersById.values()];
    const ids = resolveMentionedMembers(members, messages, userId, config.prefetchMaxMembers);
    if (ids.length === 0) return null;

    const lastUserText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const priceQuestion = mentionsPrice(lastUserText);
    const readLinks =
      config.linkReaderEnabled &&
      (config.prefetchReadLinks === 'always' || (config.prefetchReadLinks === 'price' && priceQuestion));
    const order = priceQuestion ? priceOrder(lastUserText) : '';

    const started = Date.now();
    const reports = await Promise.all(
      ids.map((id) =>
        this.memberReport(userId, state, {
          member: `M${state.memberNumbers.get(id)}`,
          readLinks,
          order,
          // the gifts still without a price get a web search, for the questions about prices
          searchPrices: readLinks && priceQuestion,
          maxChars: Math.floor(config.memberGiftsMaxChars / ids.length),
        }),
      ),
    );
    const done = reports.filter((report) => !report.error && report.content);
    if (done.length === 0) return null;
    logger.debug(
      `Shopia: pre-read of ${done.length} member(s) in ${Date.now() - started} ms (links ${readLinks ? 'read' : 'not read'}, ` +
        `${done.reduce((total, r) => total + (r.stats?.linksOk || 0), 0)} page(s) read)`,
    );

    return {
      text: `${PREFETCH_MARKER}\n${done.map((report) => report.content).join('\n\n')}\n[Fin des données lues par le serveur]`,
      sources: done.flatMap((report) => report.sources),
      names: ids.map((id) => displayName(state.data.usersById.get(id))),
    };
  }

  /** The conversation with the pre-read added to the last user message. */
  withPrefetch(messages, prefetch) {
    if (!prefetch) return messages;
    const index = messages.length - 1;
    if (index < 0 || messages[index].role !== 'user') return messages;
    const copy = [...messages];
    copy[index] = { ...copy[index], content: `${copy[index].content}\n\n${prefetch.text}` };
    return copy;
  }

  /**
   * Answer the conversation of the user.
   * @param userId the authenticated user
   * @param messages the conversation ({ role: 'user' | 'assistant', content }) already validated by the route
   * @returns { reply, sources: [{ title, url }] }
   */
  async chat(userId, messages) {
    const config = getConfig();
    if (!config.enabled) throw new ShopiaError("Shopia n'est pas activée sur ce serveur.", 503);

    const webSearchEnabled = config.searxngUrl !== '';
    const { context, level, shortened, linkIndex, memberNumbers, data } = await this.buildContext(userId);
    const linkReaderEnabled = config.linkReaderEnabled && linkIndex.byNumber.size > 0;
    logger.debug(
      `Shopia: context of ${context.length} chars for user ${userId}` +
        (shortened ? ` (shortened, level ${level}: SHOPIA_MAX_CONTEXT_CHARS=${config.maxContextChars})` : '') +
        `, ${linkIndex.byNumber.size} gift(s) with links`,
    );
    const toolState = { userId, data, memberNumbers, linkIndex, linksRead: 0, reports: new Map() };

    // The members named in the question: their lists and links are read before the model is called.
    let prefetch = null;
    try {
      prefetch = await this.prefetchMembers(userId, messages, toolState);
    } catch (error) {
      logger.warn(`Shopia: pre-read failed, the model will use its tools: ${error.message}`);
    }
    messages = this.withPrefetch(messages, prefetch);

    const conversation = [
      { role: 'system', content: this.buildSystemPrompt(context, webSearchEnabled, linkReaderEnabled, getSkills()) },
      ...messages,
    ];
    const tools = [
      ...(linkReaderEnabled ? [READ_GIFT_LINK_TOOL] : []),
      // the instructions and the skills describe member_gifts only with the link reader
      ...(config.linkReaderEnabled ? [MEMBER_GIFTS_TOOL] : []),
      ...(webSearchEnabled ? [WEB_SEARCH_TOOL] : []),
    ];
    const sources = prefetch ? [...prefetch.sources] : [];
    const searchNotes = [];

    // Phase 1: the model may read the gift links and search the web, up to
    // SHOPIA_MAX_TOOL_ROUNDS rounds (several tool calls can be made in one round).
    for (let round = 0; round < config.maxToolRounds; round++) {
      let result;
      try {
        result = await this.callLlm(conversation, tools);
      } catch (error) {
        if (!error.toolUseFailed) throw error;
        break; // invalid tool call even after a retry: answer with what we have
      }

      const { message } = result;
      const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      if (toolCalls.length === 0) return this.toChatResult(result, sources);

      conversation.push({ role: 'assistant', content: message.content || null, tool_calls: toolCalls });
      for (const toolCall of toolCalls) {
        const { content, sources: found, note } = await this.runToolCall(toolCall, toolState);
        sources.push(...found);
        if (note) searchNotes.push(note);
        conversation.push({ role: 'tool', tool_call_id: toolCall.id, content });
      }
    }

    // Phase 2: final answer. Nothing to call anymore: no tools and no tool
    // messages are sent (the results of the searches are given as text), otherwise
    // some models (gpt-oss) still call a tool and the provider answers with an
    // error ("Tool choice is none, but model called a tool").
    try {
      const finalConversation = this.buildFinalConversation(messages, conversation[0], searchNotes);
      return this.toChatResult(await this.callLlm(finalConversation, []), sources);
    } catch (error) {
      if (!error.toolUseFailed || sources.length === 0) throw error;
      const found = this.usedSources(sources, '');
      return {
        reply: `Je n'ai pas réussi à rédiger ma réponse, mais voici les pages que j'ai trouvées :\n${found.map((s) => `- ${s.title} : ${s.url}`).join('\n')}`,
        sources: found,
      };
    }
  }

  /**
   * Conversation of the final request: the system prompt, the messages of the
   * user and, when the model searched the web, its results as plain text added
   * to the last user message (no tool call / tool message).
   */
  buildFinalConversation(messages, systemMessage, searchNotes) {
    const final = [systemMessage, ...messages];
    if (searchNotes.length === 0) return final;

    const note =
      '\n\n[Résultats de tes recherches web et de la lecture des liens des cadeaux]\n' +
      `${searchNotes.join('\n\n')}\n` +
      '[Fin des résultats] Tu ne peux plus faire de recherche : réponds maintenant à ma demande avec ces résultats, ' +
      "en citant les URL complètes. N'invente aucun lien ni prix.";
    const last = final[final.length - 1];
    if (last.role === 'user') {
      final[final.length - 1] = { ...last, content: `${last.content}${note}` };
    } else {
      final.push({ role: 'user', content: note.trim() });
    }
    return final;
  }

  /** Reply of the model (with the sources) or the error to send when there is nothing to show. */
  toChatResult({ message, finishReason }, sources) {
    const reply = (message.content || '').trim();
    if (!reply) {
      if (finishReason === 'length') {
        logger.warn('Shopia: the answer was cut before any text (SHOPIA_LLM_MAX_TOKENS too low? reasoning models count their thinking in it)');
        throw new ShopiaError('Ma réponse était trop longue. Précise ta demande ou pose-la en plusieurs fois ?', 502);
      }
      throw new ShopiaError("Shopia n'a rien trouvé à répondre. Reformule ta question ?", 502);
    }
    return { reply, sources: this.usedSources(sources, reply) };
  }

  /** Deduplicated sources, the ones cited in the reply first. */
  usedSources(sources, reply) {
    const unique = [];
    const seen = new Set();
    sources.forEach((s) => {
      if (!seen.has(s.url)) {
        seen.add(s.url);
        unique.push(s);
      }
    });
    const cited = unique.filter((s) => reply.includes(s.url));
    return (cited.length > 0 ? cited : unique).slice(0, MAX_RETURNED_SOURCES);
  }
}

module.exports = new ShopiaController();
module.exports.ShopiaError = ShopiaError;