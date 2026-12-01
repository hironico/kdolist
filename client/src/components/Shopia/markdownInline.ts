/**
 * Inline part of the Markdown parser of the Shopia answers: bold, italic,
 * strikethrough, inline code, links (only http(s) and mailto are kept), bare
 * URLs, escapes and line breaks.
 */
import type { InlineNode, InlineOptions } from './markdownTypes';

const SAFE_URL_REGEX = /^(?:https?:\/\/|mailto:)/i;
const BARE_URL_REGEX = /^https?:\/\/[^\s<>"«»]+/;
const AUTOLINK_REGEX = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i;
// [label](url "title") and ![alt](url): one level of parentheses in the URL (wikipedia...)
const LINK_REGEX =
  /^(!?)\[([^\]\n]*)\]\(\s*<?((?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s+["'][^"'\n]*["'])?\s*\)/;
const INLINE_CODE_REGEX = /^(`+)([^\n]*?[^`\n])\1(?!`)/;
const HTML_BREAK_REGEX = /^<br\s*\/?>/i;
const ESCAPABLE_REGEX = /[\\`*_{}[\]()#+\-.!~|>]/;
// Characters ending a sentence right after a bare URL are not part of the URL.
const URL_TRAILING_CHARS = '.,;:!?\'’"»]*_';

// [regex, node type, needs a non word character before, bold + italic]
const EMPHASIS: Array<[RegExp, 'strong' | 'em' | 'del', boolean, boolean]> = [
  [/^\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/, 'strong', false, true],
  [/^\*\*(?=\S)([\s\S]*?\S)\*\*/, 'strong', false, false],
  [/^__(?=\S)([\s\S]*?\S)__(?!\w)/, 'strong', true, false],
  [/^~~(?=\S)([\s\S]*?\S)~~/, 'del', false, false],
  [/^\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/, 'em', false, false],
  [/^_(?=[^\s_])([\s\S]*?[^\s_])_(?!\w)/, 'em', true, false],
];

/** Removes the punctuation ending a bare URL (keeps the balanced closing parentheses). */
export const trimUrl = (url: string): string => {
  let end = url.length;
  while (end > 0) {
    const char = url[end - 1];
    if (char === ')') {
      const head = url.slice(0, end);
      const opened = (head.match(/\(/g) || []).length;
      const closed = (head.match(/\)/g) || []).length;
      if (opened >= closed) break;
    } else if (!URL_TRAILING_CHARS.includes(char)) {
      break;
    }
    end--;
  }
  return url.slice(0, end);
};

const matchEmphasis = (rest: string, previous: string) => {
  for (const [regex, type, needsBoundary, boldItalic] of EMPHASIS) {
    if (needsBoundary && /\w/.test(previous)) continue;
    const found = rest.match(regex);
    if (found) {
      return { type, inner: boldItalic ? `*${found[1]}*` : found[1], length: found[0].length };
    }
  }
  return null;
};

/** Parses the inline elements of a text (bold, links, code...). */
export const parseInline = (text: string, options: Partial<InlineOptions> = {}): InlineNode[] => {
  const { markdown = true, links = true } = options;
  const nodes: InlineNode[] = [];
  let buffer = '';
  const push = (...added: InlineNode[]) => {
    if (buffer) {
      nodes.push({ type: 'text', text: buffer });
      buffer = '';
    }
    nodes.push(...added);
  };

  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const char = text[i];
    const previous = i > 0 ? text[i - 1] : '';

    if (links && char === 'h' && !/[\w/]/.test(previous)) {
      const bare = rest.match(BARE_URL_REGEX);
      const url = bare ? trimUrl(bare[0]) : '';
      if (url.length > 'https://'.length) {
        push({ type: 'link', href: url, children: [{ type: 'text', text: url }] });
        i += url.length;
        continue;
      }
    }

    if (!markdown) {
      buffer += char;
      i++;
      continue;
    }

    if (char === '\\' && i + 1 < text.length && ESCAPABLE_REGEX.test(text[i + 1])) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }
    if (char === '\n') {
      push({ type: 'break' });
      i++;
      continue;
    }
    const htmlBreak = char === '<' ? rest.match(HTML_BREAK_REGEX) : null;
    if (htmlBreak) {
      push({ type: 'break' });
      i += htmlBreak[0].length;
      continue;
    }
    const autolink = links && char === '<' ? rest.match(AUTOLINK_REGEX) : null;
    if (autolink) {
      push({ type: 'link', href: autolink[1], children: [{ type: 'text', text: autolink[1] }] });
      i += autolink[0].length;
      continue;
    }
    const code = char === '`' ? rest.match(INLINE_CODE_REGEX) : null;
    if (code) {
      push({ type: 'code', text: code[2].replace(/^ (.*) $/, '$1') });
      i += code[0].length;
      continue;
    }
    const isLinkStart = char === '[' || (char === '!' && text[i + 1] === '[');
    const link = isLinkStart ? rest.match(LINK_REGEX) : null;
    if (link) {
      const [all, bang, label, href] = link;
      const labelNodes: InlineNode[] = label
        ? parseInline(label, { markdown: true, links: false })
        : [{ type: 'text', text: bang ? 'image' : href }];
      // Pictures are not displayed in the chat: an image is just its description.
      if (!bang && links && SAFE_URL_REGEX.test(href))
        push({ type: 'link', href, children: labelNodes });
      else push(...labelNodes);
      i += all.length;
      continue;
    }
    const isEmphasisStart = char === '*' || char === '_' || char === '~';
    const emphasis = isEmphasisStart ? matchEmphasis(rest, previous) : null;
    if (emphasis) {
      push({ type: emphasis.type, children: parseInline(emphasis.inner, { markdown, links }) });
      i += emphasis.length;
      continue;
    }

    buffer += char;
    i++;
  }

  push();
  return nodes;
};
