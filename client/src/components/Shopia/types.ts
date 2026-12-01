/**
 * Types of the Shopia shopping assistant chat.
 */

export interface ShopiaSource {
  title: string;
  url: string;
}

export interface ShopiaMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Web pages found by Shopia while preparing this answer (assistant messages only). */
  sources?: ShopiaSource[];
  /** True when the message is an error notice displayed in the conversation (never sent to the server). */
  isError?: boolean;
}

/** Answer of POST /shopia */
export interface ShopiaAnswer {
  reply: string;
  sources: ShopiaSource[];
}

/** Answer of GET /shopia/status */
export interface ShopiaStatus {
  enabled: boolean;
  webSearch: boolean;
}
