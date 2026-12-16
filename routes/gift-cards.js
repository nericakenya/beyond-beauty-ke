// Gift cards: public API. Off unless GIFT_CARDS_ENABLED is set, so the code can ship dark.
// Codes are never put in URLs or logs: they travel in POST bodies only.
const express = require('express');
const router = express.Router();
const cfg = require('../lib/gift-cards/config');
const rules = require('../lib/gift-cards/rules');
const { requestMessage, whatsappUrl } = require('../lib/gift-cards/message');
const { getService } = require('../lib/gift-cards');
const { createLimiter } = require('../lib/gift-cards/ratelimit');

const ip = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const device = (req) => String(req.headers['x-bb-device'] || '').slice(0, 64) || null;

router.use((req, res, next) => (cfg.enabled() ? next() : res.status(404).json({ error: 'Not found' })));

// What the builder needs: amounts, limits and the designs (artwork is config, not layout).
router.get('/config', (req, res) => {
  res.json({ minAmount: cfg.minAmount, maxAmount: cfg.maxAmount, step: cfg.step, quickPicks: cfg.quickPicks, messageMax: cfg.messageMax, nameMax: cfg.nameMax, validityMonths: cfg.validityMonths, designs: cfg.designs });
});

// A request is cheap to make but writes a row, so keep a lid on it: 10 per hour per IP.
const requestLimiter = createLimiter({ max: 10, windowMs: 60 * 60 * 1000, delayMs: 0 });
router.post('/requests', async (req, res) => {
  const k = 'req:' + ip(req);
  if (requestLimiter.blocked(k)) return res.status(429).json({ ok: false, error: 'Too many requests. Please try again later.' });
  try {
    const out = await getService().createRequest(req.body || {});
    if (!out.ok) return res.status(400).json({ ok: false, errors: out.errors });
    requestLimiter.fail(k); // counts every request made, not only failures
    const text = requestMessage({ ref: out.ref, ...out.value });
    res.status(201).json({ ok: true, ref: out.ref, message: text, whatsappUrl: whatsappUrl(text) });
  } catch (e) {
    console.error('[GiftCards] request failed:', e.response ? JSON.stringify(e.response.data) : e.message);
    res.status(500).json({ ok: false, error: 'Something went wrong. Please try again.' });
  }
});

module.exports = router;
