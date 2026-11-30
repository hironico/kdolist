import React from 'react';

import { Box, Chip, Stack, Typography } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';

import { ShopiaStatus } from './types';

const SUGGESTIONS = [
  'Une idée de cadeau pour quelqu’un de ma tribu ?',
  'Quels cadeaux sont encore libres dans les listes de ma tribu ?',
  'Trouve-moi un cadeau à moins de 30 €',
  'Où acheter un des cadeaux de ma liste au meilleur prix ?',
];

type ShopiaWelcomeProps = {
  /** null while the status is loading */
  status: ShopiaStatus | null;
  disabled: boolean;
  onSuggestion: (text: string) => void;
};

/** Empty conversation: Shopia introduces itself and suggests a few questions. */
const ShopiaWelcome: React.FC<ShopiaWelcomeProps> = ({ status, disabled, onSuggestion }) => {
  const notEnabled = status?.enabled === false;
  const intro = notEnabled
    ? "Shopia n'est pas encore activée sur ce serveur. Reviens un peu plus tard !"
    : `Je connais les listes de cadeaux de tes tribus${
        status?.webSearch === false ? '' : ' et je peux chercher sur le web'
      } pour t'aider à trouver le cadeau parfait. Que cherches-tu ?`;

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        pt: 3,
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: 72,
          height: 72,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'primary.main',
          color: 'primary.contrastText',
          mb: 2,
        }}
      >
        <AutoAwesomeIcon sx={{ fontSize: 36 }} />
      </Box>
      <Typography variant="h5" component="h2" gutterBottom>
        Bonjour, je suis Shopia !
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420, mb: 3 }}>
        {intro}
      </Typography>
      {!notEnabled && (
        <Stack spacing={1} sx={{ width: '100%', maxWidth: 420 }}>
          {SUGGESTIONS.map((suggestion) => (
            <Chip
              key={suggestion}
              label={suggestion}
              onClick={() => onSuggestion(suggestion)}
              disabled={disabled}
              variant="outlined"
              sx={{ height: 'auto', py: 1, '& .MuiChip-label': { whiteSpace: 'normal' } }}
            />
          ))}
        </Stack>
      )}
    </Box>
  );
};

export default ShopiaWelcome;
