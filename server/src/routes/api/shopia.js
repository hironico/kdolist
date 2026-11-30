const express = require('express');
const { authenticateJWT } = require('./auth');
const shopiaController = require('../../controller/shopiacontroller');
const { ShopiaError } = require('../../controller/shopiacontroller');
const logger = require('../../logger');

const shopiaApi = express.Router();

// Limits of the conversation sent by the client.
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 4000;

// Simple in-memory rate limit per user (sliding window).
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = parseInt(process.env.SHOPIA_RATE_LIMIT_PER_MINUTE, 10) || 10;
const requestsByUser = new Map();

const isRateLimited = (userId) => {
    const now = Date.now();
    const recent = (requestsByUser.get(userId) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
        requestsByUser.set(userId, recent);
        return true;
    }
    recent.push(now);
    requestsByUser.set(userId, recent);
    return false;
};

// Forget the users that did not talk to Shopia for a while.
setInterval(() => {
    const now = Date.now();
    for (const [userId, times] of requestsByUser) {
        if (times.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) requestsByUser.delete(userId);
    }
}, 5 * RATE_LIMIT_WINDOW_MS).unref();

/**
 * Keep only the user / assistant messages (the system prompt and the tools are
 * built by the server, never by the client). Returns null when invalid.
 */
const sanitizeMessages = (messages) => {
    if (!Array.isArray(messages)) return null;
    const clean = messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_MESSAGE_CHARS) }))
        .filter((m) => m.content !== '')
        .slice(-MAX_MESSAGES);
    if (clean.length === 0 || clean[clean.length - 1].role !== 'user') return null;
    return clean;
};

/**
 * Is Shopia enabled on this server?
 */
shopiaApi.get('/status', authenticateJWT, (req, res) => {
    res.json(shopiaController.getStatus());
});

/**
 * Send the conversation to Shopia and get its answer.
 * Body: { messages: [{ role: 'user' | 'assistant', content: string }] } (last one from the user)
 * Returns: { reply: string, sources: [{ title, url }] }
 */
shopiaApi.post('/', authenticateJWT, async (req, res) => {
    const messages = sanitizeMessages(req.body?.messages);
    if (!messages) {
        res.status(400).send('Invalid conversation: the last message must be a non empty user message.');
        return;
    }

    if (isRateLimited(req.user.id)) {
        res.status(429).send('Doucement ! Shopia a besoin de souffler, réessaie dans une minute.');
        return;
    }

    try {
        const answer = await shopiaController.chat(req.user.id, messages);
        res.json(answer);
    } catch (error) {
        if (error instanceof ShopiaError) {
            if (error.retryAfter !== undefined) res.set('Retry-After', String(error.retryAfter));
            res.status(error.status).send(error.message);
            return;
        }
        logger.error(`Shopia chat failed: ${error.stack || error}`);
        res.status(500).send('Shopia a rencontré une erreur inattendue.');
    }
});

module.exports = { shopiaApi };