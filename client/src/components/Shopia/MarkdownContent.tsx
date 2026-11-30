import React, { useMemo } from 'react';

import { Box } from '@mui/material';

import Highlight from './Highlight';
import MarkdownTable from './MarkdownTable';
import { parseInline, parseMarkdown } from './markdown';
import type { Block } from './markdownTypes';
import { renderInlines } from './renderInlines';

const CODE_FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';
// Space between two blocks of a message (not after the last one).
const spaced = { '&:not(:last-child)': { mb: 1 } };

const renderBlocks = (blocks: Block[], terms: string[]): React.ReactNode[] =>
  blocks.map((block, index) => {
    switch (block.type) {
      case 'paragraph':
        return (
          <Box key={index} component="p" sx={{ m: 0, ...spaced }}>
            {renderInlines(block.inlines, terms)}
          </Box>
        );
      case 'heading':
        // Titles are not displayed big in a chat bubble: just bold text.
        return (
          <Box
            key={index}
            component="p"
            sx={{
              m: 0,
              fontWeight: 700,
              fontSize: block.level <= 2 ? '1.05em' : undefined,
              ...spaced,
            }}
          >
            {renderInlines(block.inlines, terms)}
          </Box>
        );
      case 'code':
        return (
          <Box
            key={index}
            component="pre"
            sx={{
              m: 0,
              p: 1.25,
              overflowX: 'auto',
              borderRadius: '10px',
              bgcolor: 'action.hover',
              fontFamily: CODE_FONT,
              fontSize: '0.85em',
              whiteSpace: 'pre',
              ...spaced,
            }}
          >
            <Highlight text={block.text} terms={terms} />
          </Box>
        );
      case 'list':
        return (
          <Box
            key={index}
            component={block.ordered ? 'ol' : 'ul'}
            start={block.ordered ? block.start : undefined}
            sx={{ m: 0, pl: 3, '& ul, & ol': { mt: 0.5 }, ...spaced }}
          >
            {block.items.map((item, itemIndex) => (
              <Box key={itemIndex} component="li" sx={{ '&:not(:last-child)': { mb: 0.5 } }}>
                {renderBlocks(item, terms)}
              </Box>
            ))}
          </Box>
        );
      case 'quote':
        return (
          <Box
            key={index}
            component="blockquote"
            sx={{
              m: 0,
              pl: 1.5,
              borderLeft: '3px solid',
              borderColor: 'divider',
              color: 'text.secondary',
              ...spaced,
            }}
          >
            {renderBlocks(block.blocks, terms)}
          </Box>
        );
      case 'table':
        return (
          <MarkdownTable
            key={index}
            align={block.align}
            header={block.header}
            rows={block.rows}
            terms={terms}
          />
        );
      case 'hr':
        return (
          <Box
            key={index}
            component="hr"
            sx={{ my: 1, border: 0, borderTop: '1px solid', borderColor: 'divider' }}
          />
        );
    }
  });

type MarkdownContentProps = {
  text: string;
  /** false: plain text with clickable URLs (the messages typed by the user) */
  markdown?: boolean;
  /** Folded search terms to highlight (see searchTerms) */
  terms?: string[];
};

const NO_TERMS: string[] = [];

/** Content of a message: the Markdown of Shopia's answers, or the plain text typed by the user. */
const MarkdownContent: React.FC<MarkdownContentProps> = ({
  text,
  markdown = true,
  terms = NO_TERMS,
}) => {
  const blocks = useMemo<Block[]>(
    () =>
      markdown
        ? parseMarkdown(text)
        : [{ type: 'paragraph', inlines: parseInline(text, { markdown: false }) }],
    [text, markdown],
  );

  return (
    <Box
      sx={{ whiteSpace: markdown ? 'normal' : 'pre-wrap', overflowWrap: 'anywhere', minWidth: 0 }}
    >
      {renderBlocks(blocks, terms)}
    </Box>
  );
};

export default MarkdownContent;
