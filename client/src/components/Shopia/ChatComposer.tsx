import React, { useState } from 'react';

import { Box, IconButton, InputBase } from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';

import { liquidGlassSx } from '@/theme/ios27';

const MAX_MESSAGE_LENGTH = 4000;

type ChatComposerProps = {
  disabled: boolean;
  onSend: (text: string) => void;
};

/**
 * Message input of the Shopia chat: a Liquid Glass capsule with a round send
 * button, like the iOS Messages composer. Enter sends, Shift+Enter adds a line.
 */
const ChatComposer: React.FC<ChatComposerProps> = ({ disabled, onSend }) => {
  const [text, setText] = useState('');
  const canSend = !disabled && text.trim() !== '';

  const send = () => {
    if (!canSend) return;
    onSend(text.trim());
    setText('');
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    // isComposing: don't send while an IME composition is in progress
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  return (
    <Box
      component="form"
      onSubmit={(event: React.FormEvent) => {
        event.preventDefault();
        send();
      }}
      sx={{
        ...liquidGlassSx,
        display: 'flex',
        alignItems: 'flex-end',
        gap: 1,
        pl: 2,
        pr: 0.75,
        py: 0.75,
        borderRadius: '24px',
      }}
    >
      <InputBase
        value={text}
        onChange={(event) => setText(event.target.value.slice(0, MAX_MESSAGE_LENGTH))}
        onKeyDown={handleKeyDown}
        placeholder="Demande une idée à Shopia…"
        multiline
        maxRows={5}
        inputProps={{ 'aria-label': 'message pour Shopia', enterKeyHint: 'send' }}
        sx={{
          flex: 1,
          py: 0.75,
          fontSize: '1rem' /* ≥16px to avoid iOS Safari zooming on focus */,
        }}
      />
      <IconButton
        type="submit"
        disabled={!canSend}
        aria-label="envoyer"
        sx={{
          width: 36,
          height: 36,
          mb: '2px',
          bgcolor: 'primary.main',
          color: 'primary.contrastText',
          '&:hover': { bgcolor: 'primary.dark' },
          '&.Mui-disabled': { bgcolor: 'action.disabledBackground', color: 'action.disabled' },
        }}
      >
        <ArrowUpwardIcon fontSize="small" />
      </IconButton>
    </Box>
  );
};

export default ChatComposer;
