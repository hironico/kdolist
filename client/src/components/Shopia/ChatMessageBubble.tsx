import React from 'react';

import { Box, Chip, Stack } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import LinkIcon from '@mui/icons-material/Link';

import MarkdownContent from './MarkdownContent';
import { ShopiaMessage } from './types';

const hostname = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (_error) {
    return url;
  }
};

type ChatMessageBubbleProps = {
  message: ShopiaMessage;
  /** Folded words of the search in the conversation, highlighted in the message. */
  terms?: string[];
};

/**
 * One message of the Shopia conversation, as an iOS Messages-like bubble:
 * the user on the right (accent colour), Shopia on the left (grey) with the
 * web pages it used as link chips below. The answers of Shopia are Markdown;
 * the messages typed by the user and the error notices are plain text.
 */
const ChatMessageBubble: React.FC<ChatMessageBubbleProps> = ({ message, terms }) => {
  const isUser = message.role === 'user';
  const isMarkdown = !isUser && !message.isError;

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: isUser ? 'flex-end' : 'flex-start',
        mb: 1.5,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, maxWidth: '85%' }}>
        {!isUser && (
          <Box
            aria-hidden="true"
            sx={{
              flexShrink: 0,
              width: 28,
              height: 28,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: message.isError ? 'error.main' : 'primary.main',
              color: 'primary.contrastText',
            }}
          >
            {message.isError ? (
              <ErrorOutlineIcon sx={{ fontSize: 18 }} />
            ) : (
              <AutoAwesomeIcon sx={{ fontSize: 16 }} />
            )}
          </Box>
        )}
        <Box
          sx={(theme) => ({
            px: 1.75,
            py: 1,
            borderRadius: '20px',
            borderBottomRightRadius: isUser ? '6px' : '20px',
            borderBottomLeftRadius: isUser ? '20px' : '6px',
            bgcolor: isUser
              ? 'primary.main'
              : theme.palette.mode === 'dark'
                ? 'rgba(120,120,128,0.32)'
                : 'rgba(120,120,128,0.14)',
            color: isUser
              ? 'primary.contrastText'
              : message.isError
                ? 'error.main'
                : 'text.primary',
            typography: 'body1',
            overflowWrap: 'anywhere',
            minWidth: 0,
            '& a': { color: isUser ? 'inherit' : undefined },
          })}
        >
          <MarkdownContent text={message.content} markdown={isMarkdown} terms={terms} />
        </Box>
      </Box>

      {!isUser && message.sources && message.sources.length > 0 && (
        <Stack
          direction="row"
          flexWrap="wrap"
          useFlexGap
          spacing={0.75}
          sx={{ mt: 0.75, pl: '36px', maxWidth: '85%' }}
        >
          {message.sources.map((source) => (
            <Chip
              key={source.url}
              component="a"
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              clickable
              size="small"
              variant="outlined"
              icon={<LinkIcon />}
              label={hostname(source.url)}
              title={source.title || source.url}
              sx={{ maxWidth: 220 }}
            />
          ))}
        </Stack>
      )}
    </Box>
  );
};

export default ChatMessageBubble;
