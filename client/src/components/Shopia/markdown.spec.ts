import { describe, expect, test } from 'vitest';

import { InlineNode, parseInline, trimUrl } from './markdown';

const text = (value: string): InlineNode => ({ type: 'text', text: value });
const link = (href: string, label = href): InlineNode => ({
  type: 'link',
  href,
  children: [text(label)],
});

describe('parseInline', () => {
  test('bold, italic, strikethrough and code', () => {
    expect(parseInline('a **gras** b *italique* c ~~barré~~ d `code`')).toEqual([
      text('a '),
      { type: 'strong', children: [text('gras')] },
      text(' b '),
      { type: 'em', children: [text('italique')] },
      text(' c '),
      { type: 'del', children: [text('barré')] },
      text(' d '),
      { type: 'code', text: 'code' },
    ]);
  });

  test('underscores: bold and italic, but not inside a word', () => {
    expect(parseInline('__gras__ et _italique_')).toEqual([
      { type: 'strong', children: [text('gras')] },
      text(' et '),
      { type: 'em', children: [text('italique')] },
    ]);
    expect(parseInline('snake_case_name')).toEqual([text('snake_case_name')]);
  });

  test('bold and italic together, and nesting', () => {
    expect(parseInline('***important***')).toEqual([
      { type: 'strong', children: [{ type: 'em', children: [text('important')] }] },
    ]);
    expect(parseInline('**un *deux* trois**')).toEqual([
      {
        type: 'strong',
        children: [text('un '), { type: 'em', children: [text('deux')] }, text(' trois')],
      },
    ]);
  });

  test('a lone star or an operator is plain text', () => {
    expect(parseInline('2 * 3 = 6')).toEqual([text('2 * 3 = 6')]);
    expect(parseInline('prix : 10 *')).toEqual([text('prix : 10 *')]);
  });

  test('links with a label, with a title and with parentheses in the address', () => {
    expect(parseInline('[Lego](https://lego.com/fr)')).toEqual([
      link('https://lego.com/fr', 'Lego'),
    ]);
    expect(parseInline('[Lego](https://lego.com "le site")')).toEqual([
      link('https://lego.com', 'Lego'),
    ]);
    expect(parseInline('[Wiki](https://fr.wikipedia.org/wiki/Lego_(jeu))')).toEqual([
      link('https://fr.wikipedia.org/wiki/Lego_(jeu)', 'Wiki'),
    ]);
  });

  test('a bold label in a link', () => {
    expect(parseInline('[**Lego**](https://lego.com)')).toEqual([
      {
        type: 'link',
        href: 'https://lego.com',
        children: [{ type: 'strong', children: [text('Lego')] }],
      },
    ]);
  });

  test('bare URLs: punctuation after the address is not part of it', () => {
    expect(parseInline('Voir https://example.com/a.')).toEqual([
      text('Voir '),
      link('https://example.com/a'),
      text('.'),
    ]);
    expect(parseInline('(voir https://example.com/a)')).toEqual([
      text('(voir '),
      link('https://example.com/a'),
      text(')'),
    ]);
    expect(parseInline('https://fr.wikipedia.org/wiki/Lego_(jeu)')).toEqual([
      link('https://fr.wikipedia.org/wiki/Lego_(jeu)'),
    ]);
  });

  test('a bare URL inside a link label is not nested', () => {
    expect(parseInline('[https://a.com](https://a.com)')).toEqual([link('https://a.com')]);
  });

  test('autolinks <url>', () => {
    expect(parseInline('<https://example.com>')).toEqual([link('https://example.com')]);
  });

  test('dangerous links are not links', () => {
    expect(parseInline('[clic](javascript:alert(1))')).toEqual([text('clic')]);
    expect(parseInline('[clic](data:text/html;base64,AAAA)')).toEqual([text('clic')]);
    expect(parseInline('<javascript:alert(1)>')).toEqual([text('<javascript:alert(1)>')]);
  });

  test('images become the text of their description', () => {
    expect(parseInline('![un lego](https://example.com/a.png)')).toEqual([text('un lego')]);
  });

  test('HTML is kept as text, never interpreted', () => {
    expect(parseInline('<script>alert(1)</script>')).toEqual([text('<script>alert(1)</script>')]);
    expect(parseInline('<b>gras</b>')).toEqual([text('<b>gras</b>')]);
  });

  test('line breaks: newline and <br>', () => {
    expect(parseInline('a\nb<br>c')).toEqual([
      text('a'),
      { type: 'break' },
      text('b'),
      { type: 'break' },
      text('c'),
    ]);
  });

  test('escapes', () => {
    expect(parseInline('\\*pas italique\\*')).toEqual([text('*pas italique*')]);
  });

  test('without markdown, only the URLs are recognised (texts typed by the user)', () => {
    expect(parseInline('un **test** https://a.com', { markdown: false })).toEqual([
      text('un **test** '),
      link('https://a.com'),
    ]);
  });
});

describe('trimUrl', () => {
  test('removes the closing punctuation, keeps balanced parentheses', () => {
    expect(trimUrl('https://a.com/x.')).toBe('https://a.com/x');
    expect(trimUrl('https://a.com/x),')).toBe('https://a.com/x');
    expect(trimUrl('https://a.com/x_(y)')).toBe('https://a.com/x_(y)');
    expect(trimUrl('https://a.com/x**')).toBe('https://a.com/x');
  });
});
