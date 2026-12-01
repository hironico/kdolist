/**
 * Small Markdown parser for the answers of Shopia (the models answer in
 * Markdown): paragraphs, headings, code blocks, bullet / numbered lists
 * (nested), blockquotes, tables and horizontal rules. The inline part (bold,
 * links...) is in markdownInline.ts. No library is needed and no HTML is
 * ever produced: MarkdownContent renders the tree with React elements.
 */
import { parseInline } from './markdownInline';
import type { Block, InlineNode, TableAlign } from './markdownTypes';

export { parseInline, trimUrl } from './markdownInline';
export type { Block, InlineNode, TableAlign } from './markdownTypes';

const FENCE_REGEX = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/;
const HEADING_REGEX = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR_REGEX = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE_REGEX = /^\s{0,3}>\s?(.*)$/;
const LIST_ITEM_REGEX = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_SEPARATOR_REGEX = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const isBlank = (line: string) => line.trim() === '';
const indentOf = (line: string) => line.length - line.replace(/^[ \t]+/, '').length;

/** Cells of a table row ("| a | b |" -> ["a", "b"]), `\|` is a pipe in a cell. */
const splitRow = (line: string): string[] => {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
};

const alignOf = (cell: string): TableAlign => {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return left ? 'left' : null;
};

const startsBlock = (line: string, next?: string): boolean =>
  FENCE_REGEX.test(line) ||
  HEADING_REGEX.test(line) ||
  HR_REGEX.test(line) ||
  QUOTE_REGEX.test(line) ||
  LIST_ITEM_REGEX.test(line) ||
  (line.includes('|') &&
    next !== undefined &&
    TABLE_SEPARATOR_REGEX.test(next) &&
    next.includes('-'));

/** Parses the lines of a list (starting at a list item) and returns the list and the next line. */
const parseList = (lines: string[], from: number): [Block, number] => {
  const first = lines[from].match(LIST_ITEM_REGEX) as RegExpMatchArray;
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const start = ordered ? parseInt(first[2], 10) : 1;
  const items: Block[][] = [];

  let i = from;
  while (i < lines.length) {
    const item = lines[i].match(LIST_ITEM_REGEX);
    if (!item || item[1].length !== baseIndent || /\d/.test(item[2]) !== ordered) break;

    const content: string[] = [item[3]];
    i++;
    while (i < lines.length) {
      const line = lines[i];
      if (isBlank(line)) {
        // a blank line continues the item only when an indented line follows
        const following = lines.slice(i + 1).find((l) => !isBlank(l));
        if (following !== undefined && indentOf(following) > baseIndent) {
          content.push('');
          i++;
          continue;
        }
        break;
      }
      const sibling = line.match(LIST_ITEM_REGEX);
      if (sibling && sibling[1].length <= baseIndent) break;
      if (indentOf(line) <= baseIndent && startsBlock(line, lines[i + 1])) break;
      content.push(line.slice(Math.min(indentOf(line), baseIndent + 2)));
      i++;
    }
    items.push(parseBlocks(content));
    // blank lines between two items of the same list
    while (i < lines.length && isBlank(lines[i])) {
      const following = lines.slice(i + 1).find((l) => !isBlank(l));
      const next = following?.match(LIST_ITEM_REGEX);
      if (next && next[1].length === baseIndent && /\d/.test(next[2]) === ordered) i++;
      else break;
    }
  }
  return [{ type: 'list', ordered, start, items }, i];
};

/** Parses the lines of a table (header, separator, rows) and returns the table and the next line. */
const parseTable = (lines: string[], from: number): [Block, number] => {
  const header = splitRow(lines[from]);
  const align = splitRow(lines[from + 1]).map(alignOf);
  const rows: InlineNode[][][] = [];
  let i = from + 2;
  while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) {
    const cells = splitRow(lines[i]);
    rows.push(header.map((_, column) => parseInline(cells[column] ?? '')));
    i++;
  }
  return [{ type: 'table', align, header: header.map((cell) => parseInline(cell)), rows }, i];
};

/** Parses the lines of a code block (fenced) and returns the block and the next line. */
const parseFence = (lines: string[], from: number): [Block, number] => {
  const fence = lines[from].match(FENCE_REGEX) as RegExpMatchArray;
  const marker = fence[1];
  const code: string[] = [];
  let i = from + 1;
  while (
    i < lines.length &&
    !new RegExp(`^\\s{0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines[i])
  ) {
    code.push(lines[i]);
    i++;
  }
  return [{ type: 'code', text: code.join('\n'), lang: fence[2] || undefined }, i + 1];
};

/** Parses lines of Markdown into blocks. Function declaration: lists and quotes call it recursively. */
function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i++;
      continue;
    }

    if (FENCE_REGEX.test(line)) {
      const [block, next] = parseFence(lines, i);
      blocks.push(block);
      i = next;
      continue;
    }

    const heading = line.match(HEADING_REGEX);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, inlines: parseInline(heading[2]) });
      i++;
      continue;
    }

    if (HR_REGEX.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    if (QUOTE_REGEX.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && !isBlank(lines[i])) {
        const quote = lines[i].match(QUOTE_REGEX);
        // a line without ">" continues the paragraph of the quote (lazy continuation)
        if (!quote && startsBlock(lines[i], lines[i + 1])) break;
        quoted.push(quote ? quote[1] : lines[i]);
        i++;
      }
      blocks.push({ type: 'quote', blocks: parseBlocks(quoted) });
      continue;
    }

    if (LIST_ITEM_REGEX.test(line)) {
      const [block, next] = parseList(lines, i);
      blocks.push(block);
      i = next;
      continue;
    }

    const next = lines[i + 1];
    if (
      line.includes('|') &&
      next !== undefined &&
      next.includes('-') &&
      TABLE_SEPARATOR_REGEX.test(next)
    ) {
      const [block, after] = parseTable(lines, i);
      blocks.push(block);
      i = after;
      continue;
    }

    // paragraph: lines up to a blank line or the start of another block
    const paragraph: string[] = [line];
    i++;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i], lines[i + 1])) {
      paragraph.push(lines[i]);
      i++;
    }
    blocks.push({
      type: 'paragraph',
      inlines: parseInline(paragraph.map((l) => l.trim()).join('\n')),
    });
  }

  return blocks;
}

/** Parses the Markdown text of an answer of Shopia into blocks. */
export const parseMarkdown = (text: string): Block[] =>
  parseBlocks(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));

/** Text of the inline nodes, without any formatting (used by the search in the conversation). */
export const inlineToPlainText = (nodes: InlineNode[]): string =>
  nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
        case 'code':
          return node.text;
        case 'break':
          return '\n';
        default:
          return inlineToPlainText(node.children);
      }
    })
    .join('');

const blockToPlainText = (block: Block): string => {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
      return inlineToPlainText(block.inlines);
    case 'code':
      return block.text;
    case 'list':
      return block.items.map((item) => item.map(blockToPlainText).join('\n')).join('\n');
    case 'quote':
      return block.blocks.map(blockToPlainText).join('\n');
    case 'table':
      return [block.header, ...block.rows]
        .map((row) => row.map(inlineToPlainText).join(' '))
        .join('\n');
    default:
      return '';
  }
};

/** Text of a Markdown answer without the Markdown symbols (links keep their label and their address). */
export const markdownToPlainText = (text: string): string => {
  const links: string[] = [];
  const collect = (nodes: InlineNode[]) =>
    nodes.forEach((node) => {
      if (node.type === 'link') links.push(node.href);
      if ('children' in node) collect(node.children);
    });
  const blocks = parseMarkdown(text);
  const visit = (block: Block) => {
    if (block.type === 'paragraph' || block.type === 'heading') collect(block.inlines);
    if (block.type === 'list') block.items.forEach((item) => item.forEach(visit));
    if (block.type === 'quote') block.blocks.forEach(visit);
    if (block.type === 'table')
      [block.header, ...block.rows].forEach((row) => row.forEach(collect));
  };
  blocks.forEach(visit);
  return [blocks.map(blockToPlainText).join('\n'), ...links].join('\n');
};
