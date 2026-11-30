import React from 'react';

import { Box, Link } from '@mui/material';

import Highlight from './Highlight';
import type { InlineNode } from './markdownTypes';

/** Renders the inline nodes of the Markdown tree, highlighting the words found by the search. */
export const renderInlines = (nodes: InlineNode[], terms: string[]): React.ReactNode[] =>
  nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return <Highlight key={index} text={node.text} terms={terms} />;
      case 'break':
        return <br key={index} />;
      case 'code':
        return (
          <Box
            key={index}
            component="code"
            sx={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '0.875em',
              px: 0.5,
              py: '1px',
              borderRadius: '5px',
              bgcolor: 'action.hover',
            }}
          >
            <Highlight text={node.text} terms={terms} />
          </Box>
        );
      case 'strong':
        return <strong key={index}>{renderInlines(node.children, terms)}</strong>;
      case 'em':
        return <em key={index}>{renderInlines(node.children, terms)}</em>;
      case 'del':
        return <del key={index}>{renderInlines(node.children, terms)}</del>;
      case 'link':
        return (
          <Link
            key={index}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ overflowWrap: 'anywhere' }}
          >
            {renderInlines(node.children, terms)}
          </Link>
        );
    }
  });
