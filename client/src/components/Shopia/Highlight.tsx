import React from 'react';

import { Box } from '@mui/material';

import { findMatches } from './search';

type HighlightProps = {
  text: string;
  /** Folded search terms (see searchTerms); no terms: the text is displayed as is. */
  terms: string[];
};

/** Text where the words found by the search of the conversation are highlighted. */
const Highlight: React.FC<HighlightProps> = ({ text, terms }) => {
  const ranges = findMatches(text, terms);
  if (ranges.length === 0) return <>{text}</>;

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  ranges.forEach(([start, end], index) => {
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <Box
        key={index}
        component="mark"
        sx={{
          // keeps the colour of the text: readable in the user and assistant bubbles
          color: 'inherit',
          bgcolor: 'rgba(255, 204, 0, 0.55)',
          borderRadius: '3px',
          px: '1px',
        }}
      >
        {text.slice(start, end)}
      </Box>,
    );
    cursor = end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
};

export default Highlight;
