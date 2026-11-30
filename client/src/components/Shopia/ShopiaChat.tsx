import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Box, Button, Typography } from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';

import { apiBaseUrl } from '@/config';
import { useAuthenticatedApi } from '@/hooks/useAuthenticatedApi';
import { FLOATING_ACTION_PILL_CLEARANCE } from '@/sections/FloatingActionPill';

import ChatComposer from './ChatComposer';
import ChatMessageBubble from './ChatMessageBubble';
import { markdownToPlainText } from './markdown';
import { matchesTerms, searchTerms } from './search';
import ShopiaWelcome from './ShopiaWelcome';
import TypingIndicator from './TypingIndicator';
import { ShopiaAnswer, ShopiaMessage, ShopiaStatus } from './types';

// The conversation survives tab switches (but not closing the app): it is
// never stored on the server.
const STORAGE_KEY = 'kdolist.shopia.conversation';
// Same limit as the server: only the last messages are sent.
const MAX_SENT_MESSAGES = 20;

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const loadConversation = (): ShopiaMessage[] => {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    return saved ? (JSON.parse(saved) as ShopiaMessage[]) : [];
  } catch (_error) {
    return [];
  }
};

/** Readable error message from a failed answer of the server. */
const errorMessage = async (response: Response): Promise<string> => {
  if (response.status === 401 || response.status === 403) {
    return 'Ta session a expiré, reconnecte-toi.';
  }
  const text = await response.text().catch(() => '');
  return text || `Shopia a rencontré une erreur (${response.status}).`;
};

/**
 * Text of a message used by the search in the conversation: without the
 * Markdown symbols (the user does not see them), with the titles and the
 * addresses of the web pages found by Shopia.
 */
const searchableText = (message: ShopiaMessage): string =>
  [
    message.role === 'assistant' && !message.isError
      ? markdownToPlainText(message.content)
      : message.content,
    ...(message.sources ?? []).flatMap((source) => [source.title, source.url]),
  ].join('\n');

type ShopiaChatProps = {
  /** Search in the conversation (from the floating pill): only the matching messages are shown. */
  searchQuery?: string;
};

/**
 * Chat with Shopia, the shopping assistant. Shopia knows the gift lists of
 * the confirmed members of the user's tribes (the server builds that context)
 * and can search the web to find products and shops.
 */
const ShopiaChat = ({ searchQuery = '' }: ShopiaChatProps) => {
  const api = useAuthenticatedApi();
  const [messages, setMessages] = useState<ShopiaMessage[]>(loadConversation);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<ShopiaStatus | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Search in the conversation. When the user sends a message while a search is
  // open, the filter is paused for that search text (otherwise the new message
  // and the answer would be hidden): it resumes when the search text changes.
  const [pausedQuery, setPausedQuery] = useState<string | null>(null);
  useEffect(() => {
    if (searchQuery === '') setPausedQuery(null);
  }, [searchQuery]);
  const activeQuery = searchQuery === pausedQuery ? '' : searchQuery;
  const terms = useMemo(() => searchTerms(activeQuery), [activeQuery]);
  const searching = terms.length > 0 && messages.length > 0;
  const visibleMessages = useMemo(
    () => (searching ? messages.filter((m) => matchesTerms(searchableText(m), terms)) : messages),
    [messages, terms, searching],
  );

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch (_error) {
      // storage full or disabled: the conversation is just not kept
    }
  }, [messages]);

  // Keep the last message visible (not while searching: the results are read from the top).
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: searching ? 0 : element.scrollHeight, behavior: 'smooth' });
  }, [messages, sending, searching]);

  // The status is read once, when the page opens (it only changes when the
  // server is reconfigured). A ref, not `api`, drives it: the session renewal
  // gives a new `api` and must not trigger another request.
  const statusRequested = useRef(false);
  useEffect(() => {
    if (statusRequested.current) return;
    statusRequested.current = true;

    const disabledStatus: ShopiaStatus = { enabled: false, webSearch: false };
    api
      .get(`${apiBaseUrl}/shopia/status`)
      .then((response) => (response.ok ? response.json() : disabledStatus))
      .then((data: ShopiaStatus) => setStatus(data))
      .catch(() => setStatus(disabledStatus));
  }, [api]);

  const send = useCallback(
    async (text: string) => {
      const userMessage: ShopiaMessage = { id: newId(), role: 'user', content: text };
      // Error notices are displayed only: they are not part of the conversation.
      const history = [...messages.filter((m) => !m.isError), userMessage];
      setPausedQuery(searchQuery);
      setMessages((current) => [...current, userMessage]);
      setSending(true);

      try {
        const response = await api.post(`${apiBaseUrl}/shopia`, {
          messages: history
            .slice(-MAX_SENT_MESSAGES)
            .map(({ role, content }) => ({ role, content })),
        });
        if (!response.ok) throw new Error(await errorMessage(response));

        const answer: ShopiaAnswer = await response.json();
        setMessages((current) => [
          ...current,
          { id: newId(), role: 'assistant', content: answer.reply, sources: answer.sources },
        ]);
      } catch (error) {
        // fetch throws a TypeError when the server cannot be reached
        const reason =
          error instanceof TypeError
            ? 'Impossible de joindre le serveur. Vérifie ta connexion.'
            : (error as Error).message;
        setMessages((current) => [
          ...current,
          { id: newId(), role: 'assistant', content: reason, isError: true },
        ]);
      } finally {
        setSending(false);
      }
    },
    [api, messages, searchQuery],
  );

  const disabled = sending || status?.enabled === false;

  return (
    <Box
      sx={{
        width: '100%',
        maxWidth: 720,
        height: 'calc(100vh - 64px)',
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
      }}
    >
      {/* Conversation: the only scrolling area of the page */}
      <Box
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="conversation avec Shopia"
        sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', px: 2, pt: 2, pb: 1 }}
      >
        {messages.length === 0 ? (
          <ShopiaWelcome status={status} disabled={disabled} onSuggestion={send} />
        ) : (
          <>
            {searching && (
              <Typography
                variant="caption"
                color="text.secondary"
                component="p"
                role="status"
                sx={{ textAlign: 'center', mb: 1.5 }}
              >
                {visibleMessages.length === 0
                  ? `Aucun message ne contient « ${searchQuery.trim()} »`
                  : `${visibleMessages.length} message${
                      visibleMessages.length > 1 ? 's contiennent' : ' contient'
                    } « ${searchQuery.trim()} »`}
              </Typography>
            )}
            {visibleMessages.map((message) => (
              <ChatMessageBubble key={message.id} message={message} terms={terms} />
            ))}
            {searching ? null : sending ? (
              <TypingIndicator />
            ) : (
              <Box sx={{ display: 'flex', justifyContent: 'center', mt: 1 }}>
                <Button size="small" startIcon={<RestartAltIcon />} onClick={() => setMessages([])}>
                  Nouvelle conversation
                </Button>
              </Box>
            )}
          </>
        )}
      </Box>

      {/* Composer, above the floating navigation pill */}
      <Box sx={{ px: 2, pt: 1, pb: FLOATING_ACTION_PILL_CLEARANCE, flexShrink: 0 }}>
        <ChatComposer disabled={disabled} onSend={send} />
        <Typography
          variant="caption"
          color="text.secondary"
          component="p"
          sx={{ textAlign: 'center', mt: 0.75 }}
        >
          Shopia peut se tromper : vérifie les prix et les liens.
        </Typography>
      </Box>
    </Box>
  );
};

export default ShopiaChat;
