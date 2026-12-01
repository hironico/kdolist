import { describe, expect, test } from 'vitest';

import { Block, inlineToPlainText, markdownToPlainText, parseMarkdown } from './markdown';

const types = (blocks: Block[]) => blocks.map((b) => b.type);

describe('parseMarkdown: blocks', () => {
  test('paragraphs are separated by a blank line, single newlines are line breaks', () => {
    const blocks = parseMarkdown('Ligne 1\nLigne 2\n\nParagraphe 2');
    expect(types(blocks)).toEqual(['paragraph', 'paragraph']);
    expect(blocks[0].type === 'paragraph' && blocks[0].inlines.map((n) => n.type)).toEqual([
      'text',
      'break',
      'text',
    ]);
  });

  test('headings', () => {
    const blocks = parseMarkdown('# Titre\n### Sous-titre ###\nTexte');
    expect(blocks[0]).toMatchObject({ type: 'heading', level: 1 });
    expect(blocks[1]).toMatchObject({ type: 'heading', level: 3 });
    expect(blocks[1].type === 'heading' && inlineToPlainText(blocks[1].inlines)).toBe('Sous-titre');
    expect(types(blocks)).toEqual(['heading', 'heading', 'paragraph']);
  });

  test('bullet list, with -, * and +', () => {
    for (const marker of ['-', '*', '+']) {
      const blocks = parseMarkdown(`${marker} un\n${marker} deux\n${marker} trois`);
      expect(blocks).toHaveLength(1);
      expect(blocks[0]).toMatchObject({ type: 'list', ordered: false });
      expect(blocks[0].type === 'list' && blocks[0].items).toHaveLength(3);
    }
  });

  test('numbered list keeps its first number', () => {
    const [list] = parseMarkdown('3. trois\n4. quatre');
    expect(list).toMatchObject({ type: 'list', ordered: true, start: 3 });
    expect(list.type === 'list' && list.items).toHaveLength(2);
  });

  test('a list right after a paragraph, without a blank line', () => {
    expect(types(parseMarkdown('Voici des idées :\n- un\n- deux'))).toEqual(['paragraph', 'list']);
  });

  test('nested list', () => {
    const [list] = parseMarkdown('- parent\n  - enfant 1\n  - enfant 2\n- autre');
    expect(list.type === 'list' && list.items).toHaveLength(2);
    if (list.type !== 'list') throw new Error('list expected');
    expect(types(list.items[0])).toEqual(['paragraph', 'list']);
    const nested = list.items[0][1];
    expect(nested.type === 'list' && nested.items).toHaveLength(2);
  });

  test('items separated by blank lines stay in the same list', () => {
    const blocks = parseMarkdown('1. un\n\n2. deux\n\n3. trois');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type === 'list' && blocks[0].items).toHaveLength(3);
  });

  test('an item with a continuation line and with bold text', () => {
    const [list] = parseMarkdown('- **Lego** : un jeu\n  de construction');
    if (list.type !== 'list') throw new Error('list expected');
    expect(
      inlineToPlainText((list.items[0][0] as Extract<Block, { type: 'paragraph' }>).inlines),
    ).toBe('Lego : un jeu\nde construction');
  });

  test('blockquote', () => {
    const [quote] = parseMarkdown('> citation\n> suite');
    expect(quote.type).toBe('quote');
    expect(quote.type === 'quote' && types(quote.blocks)).toEqual(['paragraph']);
  });

  test('code block: the content is not interpreted', () => {
    const [code] = parseMarkdown('```js\nconst a = **b**;\n\n- pas une liste\n```');
    expect(code).toEqual({ type: 'code', text: 'const a = **b**;\n\n- pas une liste', lang: 'js' });
  });

  test('unclosed code block takes the rest of the text', () => {
    expect(parseMarkdown('```\nabc')).toEqual([{ type: 'code', text: 'abc', lang: undefined }]);
  });

  test('horizontal rule', () => {
    expect(types(parseMarkdown('avant\n\n---\n\naprès'))).toEqual(['paragraph', 'hr', 'paragraph']);
  });

  test('table with alignment', () => {
    const [table] = parseMarkdown(
      '| Produit | Prix |\n|:--|--:|\n| Lego | 30 € |\n| Livre | 12 € |',
    );
    if (table.type !== 'table') throw new Error('table expected');
    expect(table.align).toEqual(['left', 'right']);
    expect(table.header.map(inlineToPlainText)).toEqual(['Produit', 'Prix']);
    expect(table.rows.map((row) => row.map(inlineToPlainText))).toEqual([
      ['Lego', '30 €'],
      ['Livre', '12 €'],
    ]);
  });

  test('a text with a pipe is not a table', () => {
    expect(types(parseMarkdown('a | b\nc'))).toEqual(['paragraph']);
  });

  test('empty text and Windows line endings', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(types(parseMarkdown('a\r\n\r\nb'))).toEqual(['paragraph', 'paragraph']);
  });

  test('a long realistic answer', () => {
    const answer = [
      'Voici **3 idées** pour Paul :',
      '',
      '1. **Lego Technic** – environ 30 € ([Lego](https://www.lego.com/fr))',
      '2. *Un livre de cuisine*',
      '   - rayon : https://example.com/livres.',
      '',
      '> Les prix peuvent changer.',
    ].join('\n');
    expect(types(parseMarkdown(answer))).toEqual(['paragraph', 'list', 'quote']);
  });
});

describe('markdownToPlainText', () => {
  test('removes the markdown symbols and keeps the addresses of the links', () => {
    const plain = markdownToPlainText(
      '**Lego** : [le site](https://lego.com) et `code`\n- un\n- deux',
    );
    expect(plain).toContain('Lego : le site et code');
    expect(plain).toContain('un\ndeux');
    expect(plain).toContain('https://lego.com');
    expect(plain).not.toContain('**');
    expect(plain).not.toContain('](');
  });
});
