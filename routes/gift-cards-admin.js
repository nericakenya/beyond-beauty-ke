// Gift cards: sales team API. Behind the same ADMIN_KEY as the rest of /admin, sent in a header only
// (never in the address, so it can't end up in logs). Every change records who made it.
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const cfg = require('../lib/gift-cards/config');
const { getService } = require('../lib/gift-cards');
const { repliesFor } = require('../lib/gift-cards/replies');

router.use((req, res, next) => (cfg.enabled() ? next() : res.status(404).json({ error: 'Not found' })));

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
router.use((req, res, next) => {
  const key = process.env.ADMIN_KEY;
  if (!key || !same(req.headers['x-admin-key'] || '', key)) return res.status(401).json({ error: 'Unauthorized' });
  const who = String(req.headers['x-admin-name'] || '').replace(/[^\w .'-]/g, '').trim().slice(0, 40);
  if (!who) return res.status(400).json({ error: 'Add your name first so changes can be traced to you.' });
  req.who = who;
  res.set('Cache-Control', 'no-store');
  next();
});

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) { console.error('[GiftCards admin]', e.response ? JSON.stringify(e.response.data) : e.message); res.status(500).json({ ok: false, error: 'Something went wrong. Try again.' }); }
};
const reply = (res, out) => res.status(out.ok === false ? 400 : 200).json(out);

router.get('/cards', wrap(async (req, res) => {
  res.json({ ok: true, cards: await getService().list({ status: req.query.status, q: req.query.q }) });
}));

router.get('/cards/:id', wrap(async (req, res) => {
  const svc = getService();
  const card = await svc.store.getCard(req.params.id);
  if (!card) return res.status(404).json({ ok: false, error: 'Card not found.' });
  const view = await svc.view(card);
  // ?agent=1 is for Joy: no code, no M-Pesa code, no ledger, and replies without the sales team sign-off.
  // Joy can then never see or repeat a code, whatever a customer asks her.
  if (req.query.agent === '1') {
    const { code, mpesaCode, ledger, ...safe } = view;
    return res.json({ ok: true, card: safe, replies: repliesFor({ ...view, code: null }, { sign: false }) });
  }
  res.json({ ok: true, card: view, replies: repliesFor(view) });
}));

router.post('/cards/:id/status', wrap(async (req, res) => reply(res, await getService().setPreIssueStatus(req.params.id, req.body.status, req.who))));
router.post('/cards/:id/payment-claim', wrap(async (req, res) => reply(res, await getService().logPaymentClaim(req.params.id, { ...req.body, who: req.who }))));
router.post('/cards/:id/issue', wrap(async (req, res) => {
  const out = await getService().issueCard(req.params.id, { mpesaCode: req.body.mpesaCode, who: req.who });
  if (!out.ok) return reply(res, out);
  res.json({ ok: true, card: out.card, replies: repliesFor(out.card) });
}));
router.post('/cards/:id/confirm-spend', wrap(async (req, res) => reply(res, await getService().confirmSpend(req.params.id, req.body.orderRef, { who: req.who, amount: req.body.amount }))));
router.post('/cards/:id/release', wrap(async (req, res) => reply(res, await getService().release(req.params.id, req.body.orderRef, { who: req.who, note: req.body.note }))));
router.post('/cards/:id/adjust', wrap(async (req, res) => reply(res, await getService().adjust(req.params.id, req.body.amount, req.body.note, req.who))));
router.post('/cards/:id/void', wrap(async (req, res) => reply(res, await getService().voidCard(req.params.id, req.body.note, req.who))));

// The card as a PNG, to send in the chat. Only for a card that has been issued.
router.get('/cards/:id/image.png', wrap(async (req, res) => {
  const svc = getService();
  const card = await svc.store.getCard(req.params.id);
  if (!card || !card.code) return res.status(404).json({ ok: false, error: 'No issued card here.' });
  let png;
  try { const { renderCard } = require('../lib/gift-cards/image'); png = await renderCard(card); }
  catch (e) { console.error('[GiftCards image]', e.message); return res.status(500).json({ ok: false, error: 'Could not make the card image. The code and message can still be sent.' }); }
  res.set({ 'Content-Type': 'image/png', 'Content-Disposition': `attachment; filename="gift-card-${card.ref}.png"` }).send(png);
}));

module.exports = router;
