import React from 'react';

import { Box } from '@mui/material';

import type { InlineNode, TableAlign } from './markdownTypes';
import { renderInlines } from './renderInlines';

type MarkdownTableProps = {
  align: TableAlign[];
  header: InlineNode[][];
  rows: InlineNode[][][];
  terms: string[];
};

/** Table of an answer. It scrolls sideways inside the bubble instead of widening it. */
const MarkdownTable: React.FC<MarkdownTableProps> = ({ align, header, rows, terms }) => (
  <Box sx={{ overflowX: 'auto', '&:not(:last-child)': { mb: 1 } }}>
    <Box
      component="table"
      sx={{
        borderCollapse: 'collapse',
        fontSize: '0.9em',
        '& th, & td': {
          border: '1px solid',
          borderColor: 'divider',
          px: 1,
          py: 0.5,
          verticalAlign: 'top',
        },
        '& th': { fontWeight: 700, bgcolor: 'action.hover' },
      }}
    >
      <thead>
        <tr>
          {header.map((cell, index) => (
            <Box key={index} component="th" sx={{ textAlign: align[index] ?? 'left' }}>
              {renderInlines(cell, terms)}
            </Box>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, index) => (
              <Box key={index} component="td" sx={{ textAlign: align[index] ?? 'left' }}>
                {renderInlines(cell, terms)}
              </Box>
            ))}
          </tr>
        ))}
      </tbody>
    </Box>
  </Box>
);

export default MarkdownTable;
