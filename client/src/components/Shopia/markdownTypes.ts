/**
 * Tree built by the Markdown parser of the Shopia answers (see markdown.ts).
 * MarkdownContent renders it with React elements: no HTML is ever injected.
 */

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong' | 'em' | 'del'; children: InlineNode[] }
  | { type: 'link'; href: string; children: InlineNode[] }
  | { type: 'break' };

export type TableAlign = 'left' | 'center' | 'right' | null;

export type Block =
  | { type: 'paragraph'; inlines: InlineNode[] }
  | { type: 'heading'; level: number; inlines: InlineNode[] }
  | { type: 'code'; text: string; lang?: string }
  | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'table'; align: TableAlign[]; header: InlineNode[][]; rows: InlineNode[][][] }
  | { type: 'hr' };

export type InlineOptions = {
  /** false: only the bare URLs are recognised (texts typed by the user) */
  markdown: boolean;
  /** false: no link at all (inside the label of a link) */
  links: boolean;
};
