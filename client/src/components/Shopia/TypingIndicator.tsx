import { Box, keyframes } from '@mui/material';

const typingDot = keyframes`
  0%, 80%, 100% { opacity: 0.25; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-3px); }
`;

/** Three bouncing dots displayed while Shopia prepares its answer. */
const TypingIndicator = () => (
  <Box
    role="status"
    aria-label="Shopia écrit…"
    sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: '44px', py: 1 }}
  >
    {[0, 1, 2].map((dot) => (
      <Box
        key={dot}
        sx={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          bgcolor: 'text.secondary',
          animation: `${typingDot} 1.2s ${dot * 0.15}s infinite ease-in-out`,
          '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.6 },
        }}
      />
    ))}
  </Box>
);

export default TypingIndicator;
