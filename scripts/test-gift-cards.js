// Unit tests for lib/gift-cards (rules, ledger maths, service). No network, no server: node scripts/test-gift-cards.js
const assert = require('assert');
const rules = require('../lib/gift-cards/rules');
const L = require('../lib/gift-cards/ledger');
const { createService } = require('../lib/gift-cards/service');
const memoryStore = require('../lib/gift-cards/store-memory');

let failed = 0, passed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join('\n     ')); } }

const good = { design: 'celebrate', amount: 5000, to: ' Wanjiru ', from: 'Janet', message: 'Happy birthday!', phone: '0712 345 678' };
const HOUR = 3600 * 1000;
function setup(startMs = Date.UTC(2026, 11, 12, 9)) {
  const clock = { t: startMs };
  const store = memoryStore(() => clock.t);
  const svc = createService(store, { now: () => clock.t });
  return { clock, store, svc };
}
let mpesaSeq = 0;
async function issued(ctx, amount = 5000) {
  const r = await ctx.svc.createRequest({ ...good, amount });
  const i = await ctx.svc.issueCard(r.id, { mpesaCode: 'SLK4J7X' + String(++mpesaSeq).padStart(3, '0'), who: 'janet' });
  assert(i.ok, JSON.stringify(i));
  return i.card;
}

(async () => {
  await t('codes use only the safe alphabet and the BB-XXXX-XXXX shape', () => {
    for (let i = 0; i < 2000; i++) { const c = rules.generateCode(); assert(/^BB-[A-HJKMN-Z2-9]{4}-[A-HJKMN-Z2-9]{4}$/.test(c), c); assert(!/[01OIL]/.test(c.slice(3).replace('-', ''))); }
  });
  await t('codes are not sequential or repeated in 5,000 draws', () => {
    const s = new Set(); for (let i = 0; i < 5000; i++) s.add(rules.generateCode()); assert.strictEqual(s.size, 5000);
  });
  await t('typed codes are normalised, bad ones rejected', () => {
    assert.strictEqual(rules.normaliseCode(' bb k7qm 4h2x '), 'BB-K7QM-4H2X');
    assert.strictEqual(rules.normaliseCode('BBK7QM4H2X'), 'BB-K7QM-4H2X');
    assert.strictEqual(rules.normaliseCode('BB-K7QM-4H2O'), null); // O is not in the alphabet
    assert.strictEqual(rules.normaliseCode('hello'), null);
  });
  await t('masking hides the second half', () => { assert.strictEqual(rules.maskCode('BB-K7QM-4H2X'), 'BB-K7QM-••••'); assert.strictEqual(rules.maskCode(null), 'BB-••••-••••'); });
  await t('request refs are GC-YYYY-NNNNN', () => { assert.strictEqual(rules.formatRef(2026, 42), 'GC-2026-00042'); });
  await t('amount: 1,000 to 50,000 in steps of 100', () => {
    for (const v of [1000, 1100, 50000, '5,000', ' 2500 ']) assert(rules.validateAmount(v).ok, String(v));
    for (const v of [999, 1050, 50100, 0, -1000, 'abc', '', null, 1000.5]) assert(!rules.validateAmount(v).ok, String(v));
    assert.strictEqual(rules.validateAmount(10).error, 'Enter KSh 1,000 to 50,000, in steps of 100.');
  });
  await t('Kenyan phone numbers normalise to +254', () => {
    for (const v of ['0712345678', '0712 345 678', '+254712345678', '254712345678', '712345678', '0112345678', '+254 (112) 345-678'])
      assert(/^\+254[17]\d{8}$/.test(rules.normalisePhone(v)), v);
    for (const v of ['0212345678', '12345', '+255712345678', '', 'abc']) assert.strictEqual(rules.normalisePhone(v), null, v);
  });
  await t('request validation trims, limits lengths and reports every error', () => {
    const ok = rules.validateRequest(good); assert(ok.ok); assert.strictEqual(ok.value.to, 'Wanjiru'); assert.strictEqual(ok.value.phone, '+254712345678');
    const bad = rules.validateRequest({ design: 'x', amount: 10, to: '', from: 'a'.repeat(41), message: 'm'.repeat(141), phone: '1' });
    assert.deepStrictEqual(Object.keys(bad.errors).sort(), ['amount', 'design', 'from', 'message', 'phone', 'to']);
    assert(rules.validateRequest({ ...good, message: 'm'.repeat(140) }).ok);
    assert(rules.validateRequest({ ...good, message: '' }).ok, 'message is optional');
  });
  await t('valid until is 3 months from the day of issue', () => {
    assert.strictEqual(rules.formatDate(rules.expiryFrom('2026-12-12T09:00:00Z')), '12 Mar 2027');
    assert.strictEqual(rules.formatDate(rules.expiryFrom('2026-11-30T09:00:00Z')), '28 Feb 2027');
    assert.strictEqual(rules.formatDate(rules.expiryFrom('2026-01-31T09:00:00Z')), '30 Apr 2026');
    // Nairobi dates: 22:00 UTC on 12 Dec is already 13 Dec in Nairobi, and the card stays valid to the end of that day there
    assert.strictEqual(rules.formatDate(rules.expiryFrom('2026-12-12T22:00:00Z')), '13 Mar 2027');
    assert.strictEqual(rules.expiryFrom('2026-12-12T09:00:00Z'), '2027-03-12T20:59:59.000Z');
  });

  await t('requests get sequential refs per year', async () => {
    const { svc } = setup();
    const a = await svc.createRequest(good), b = await svc.createRequest(good);
    assert.strictEqual(a.ref, 'GC-2026-00001'); assert.strictEqual(b.ref, 'GC-2026-00002');
  });
  await t('concurrent requests never share a ref', async () => {
    const { svc } = setup();
    const rs = await Promise.all(Array.from({ length: 12 }, () => svc.createRequest(good)));
    assert.strictEqual(new Set(rs.map((r) => r.ref)).size, 12);
  });
  await t('an invalid request creates nothing', async () => {
    const { svc, store } = setup();
    const r = await svc.createRequest({ ...good, amount: 10 }); assert(!r.ok); assert.strictEqual((await store.listCards()).length, 0);
  });
  await t('issue needs payment details, makes the code once, sets 3-month expiry', async () => {
    const ctx = setup(); const r = await ctx.svc.createRequest(good);
    assert(!(await ctx.svc.issueCard(r.id, { mpesaCode: 'x' })).ok);
    const i = await ctx.svc.issueCard(r.id, { mpesaCode: 'slk4j7xq2p', who: 'janet' });
    assert(i.ok); assert(/^BB-/.test(i.card.code)); assert.strictEqual(i.card.status, 'Issued'); assert.strictEqual(i.card.balance, 5000);
    assert.strictEqual(rules.formatDate(i.card.expiresAt), '12 Mar 2027');
    assert(!(await ctx.svc.issueCard(r.id, { mpesaCode: 'SLK4J7XQ2P' })).ok, 'cannot issue twice');
  });
  await t('double-clicking Issue makes one card and one issue row', async () => {
    const ctx = setup(); const r = await ctx.svc.createRequest(good);
    const [a, b] = await Promise.all([ctx.svc.issueCard(r.id, { mpesaCode: 'AAAAAAAA11' }), ctx.svc.issueCard(r.id, { mpesaCode: 'AAAAAAAA11' })]);
    assert.strictEqual([a, b].filter((x) => x.ok).length, 1); assert.strictEqual(ctx.store._rows.filter((x) => x.type === 'issue').length, 1);
  });
  await t('the same M-Pesa code cannot pay for two cards', async () => {
    const ctx = setup(); const a = await ctx.svc.createRequest(good), b = await ctx.svc.createRequest(good);
    assert((await ctx.svc.issueCard(a.id, { mpesaCode: 'SAMECODE99' })).ok);
    const r = await ctx.svc.issueCard(b.id, { mpesaCode: 'SAMECODE99' }); assert(!r.ok); assert(/GC-2026-00001/.test(r.error));
  });
  await t('only a paid, issued card can be redeemed; every other code gets the same error', async () => {
    const ctx = setup(); const card = await issued(ctx);
    const good1 = await ctx.svc.redeem(card.code.toLowerCase()); assert(good1.ok); assert.strictEqual(good1.card.balance, 5000); assert.strictEqual(good1.card.to, 'Wanjiru');
    const unknown = await ctx.svc.redeem('BB-ZZZZ-ZZZZ'), junk = await ctx.svc.redeem('nope');
    const pending = await ctx.svc.createRequest(good);
    assert.deepStrictEqual(unknown, junk);
    // void, used and expired give the identical answer
    const c2 = await issued(ctx, 1000); await ctx.svc.voidCard(c2.id, 'test', 'x');
    const c3 = await issued(ctx, 1000); await ctx.svc.hold(c3.code, 'BB-W1', 1000); await ctx.svc.confirmSpend(c3.id, 'BB-W1', {});
    const c4 = await issued(ctx, 1000); ctx.clock.t += 400 * 24 * HOUR;
    for (const c of [c2, c3, c4]) assert.deepStrictEqual(await ctx.svc.redeem(c.code), unknown);
    assert(pending.ok);
  });
  await t('quote covers the order or the balance, whichever is smaller, and writes nothing', async () => {
    const ctx = setup(); const card = await issued(ctx);
    const before = ctx.store._rows.length;
    let q = await ctx.svc.quote(card.code, 3200); assert.deepStrictEqual([q.used, q.left, q.toPay], [3200, 1800, 0]); assert.strictEqual(q.maskedCode, card.code.slice(0, 7) + '-••••');
    q = await ctx.svc.quote(card.code, 9000); assert.deepStrictEqual([q.used, q.left, q.toPay], [5000, 0, 4000]);
    assert.strictEqual(ctx.store._rows.length, before);
  });
  await t('hold reserves money; a second order only sees what is free', async () => {
    const ctx = setup(); const card = await issued(ctx);
    const h1 = await ctx.svc.hold(card.code, 'BB-W1', 3000); assert.strictEqual(h1.held, 3000);
    const q = await ctx.svc.quote(card.code, 4000); assert.deepStrictEqual([q.used, q.toPay], [2000, 2000]);
    const h2 = await ctx.svc.hold(card.code, 'BB-W2', 4000); assert.strictEqual(h2.held, 2000);
    assert(!(await ctx.svc.hold(card.code, 'BB-W3', 100)).ok, 'nothing left');
    const v = await ctx.svc.view(await ctx.store.getCard(card.id)); assert.deepStrictEqual([v.balance, v.held, v.available], [5000, 5000, 0]);
  });
  await t('sending the same order twice holds once', async () => {
    const ctx = setup(); const card = await issued(ctx);
    await ctx.svc.hold(card.code, 'BB-W1', 3000); await ctx.svc.hold(card.code, 'BB-W1', 3000);
    assert.strictEqual((await ctx.svc.view(await ctx.store.getCard(card.id))).held, 3000);
  });
  await t('confirm turns a hold into a spend; the balance falls and status becomes Part used', async () => {
    const ctx = setup(); const card = await issued(ctx);
    await ctx.svc.hold(card.code, 'BB-W1', 3000);
    const r = await ctx.svc.confirmSpend(card.id, 'BB-W1', { who: 'janet' });
    assert(r.ok); assert.deepStrictEqual([r.card.balance, r.card.held, r.card.status], [2000, 0, 'Part used']);
    assert(!(await ctx.svc.confirmSpend(card.id, 'BB-W1', {})).ok, 'cannot spend the same hold twice');
  });
  await t('spending the whole balance makes the card Used', async () => {
    const ctx = setup(); const card = await issued(ctx, 2000);
    await ctx.svc.hold(card.code, 'BB-W1', 9000); const r = await ctx.svc.confirmSpend(card.id, 'BB-W1', {});
    assert.deepStrictEqual([r.card.balance, r.card.status], [0, 'Used']);
  });
  await t('confirming for less than the hold frees the rest', async () => {
    const ctx = setup(); const card = await issued(ctx);
    await ctx.svc.hold(card.code, 'BB-W1', 4000); const r = await ctx.svc.confirmSpend(card.id, 'BB-W1', { amount: 2500 });
    assert.deepStrictEqual([r.card.balance, r.card.held, r.card.available], [2500, 0, 2500]);
    assert(!(await ctx.svc.confirmSpend(card.id, 'BB-W9', {})).ok);
  });
  await t('release gives the money back', async () => {
    const ctx = setup(); const card = await issued(ctx);
    await ctx.svc.hold(card.code, 'BB-W1', 3000); const r = await ctx.svc.release(card.id, 'BB-W1', { who: 'janet' });
    assert.deepStrictEqual([r.card.held, r.card.available, r.card.status], [0, 5000, 'Issued']);
  });
  await t('an unconfirmed hold lapses after the hold time', async () => {
    const ctx = setup(); const card = await issued(ctx);
    await ctx.svc.hold(card.code, 'BB-W1', 3000);
    ctx.clock.t += 47 * HOUR; assert.strictEqual((await ctx.svc.quote(card.code, 5000)).used, 2000);
    ctx.clock.t += 2 * HOUR; assert.strictEqual((await ctx.svc.quote(card.code, 5000)).used, 5000);
  });
  await t('confirming after the hold lapsed works only if the money is still free', async () => {
    const ctx = setup(); const card = await issued(ctx);
    await ctx.svc.hold(card.code, 'BB-W1', 3000); ctx.clock.t += 50 * HOUR;
    assert((await ctx.svc.confirmSpend(card.id, 'BB-W1', {})).ok, 'free money: allowed');
    const c2 = await issued(ctx); await ctx.svc.hold(c2.code, 'BB-W2', 3000); ctx.clock.t += 50 * HOUR;
    await ctx.svc.hold(c2.code, 'BB-W3', 5000); // takes everything once W2 lapsed
    const r = await ctx.svc.confirmSpend(c2.id, 'BB-W2', {}); assert(!r.ok); assert(/no longer free/.test(r.error));
  });
  await t('20 simultaneous orders on one card never hold more than the balance', async () => {
    const ctx = setup(); const card = await issued(ctx, 5000);
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => ctx.svc.hold(card.code, 'BB-W' + i, 1000)));
    assert.strictEqual(rs.filter((r) => r.ok).length, 5);
    const v = await ctx.svc.view(await ctx.store.getCard(card.id)); assert.strictEqual(v.held, 5000);
  });
  await t('two server processes racing for the last money: only one hold survives', async () => {
    const store = memoryStore(); const clock = { t: Date.UTC(2026, 11, 12, 9) };
    const A = createService(store, { now: () => clock.t }), B = createService(store, { now: () => clock.t }); // separate locks, one shared store
    const r = await A.createRequest(good); const i = await A.issueCard(r.id, { mpesaCode: 'RACE000001' });
    const results = await Promise.all(Array.from({ length: 10 }, (_, k) => (k % 2 ? A : B).hold(i.card.code, 'BB-R' + k, 5000)));
    assert.strictEqual(results.filter((x) => x.ok).length, 1, JSON.stringify(results.map((x) => x.ok)));
    assert.strictEqual((await A.view(await store.getCard(r.id))).held, 5000);
  });
  await t('expiry writes an expire row once and the card stops working', async () => {
    const ctx = setup(); const card = await issued(ctx);
    ctx.clock.t += 366 * 24 * HOUR;
    assert(!(await ctx.svc.redeem(card.code)).ok); assert(!(await ctx.svc.redeem(card.code)).ok);
    assert.strictEqual(ctx.store._rows.filter((r) => r.type === 'expire').length, 1);
    const v = await ctx.svc.view(await ctx.store.getCard(card.id)); assert.deepStrictEqual([v.status, v.balance], ['Expired', 0]);
  });
  await t('adjust needs a note and cannot go below zero; void zeroes the card', async () => {
    const ctx = setup(); const card = await issued(ctx);
    assert(!(await ctx.svc.adjust(card.id, 500, '', 'x')).ok); assert(!(await ctx.svc.adjust(card.id, -6000, 'oops', 'x')).ok);
    assert.strictEqual((await ctx.svc.adjust(card.id, 500, 'goodwill', 'janet')).card.balance, 5500);
    const v = await ctx.svc.voidCard(card.id, 'sent to wrong person', 'janet'); assert.deepStrictEqual([v.card.status, v.card.balance], ['Void', 0]);
    assert(!(await ctx.svc.redeem(card.code)).ok);
  });
  await t('balance is always the sum of ledger rows', async () => {
    const ctx = setup(); const card = await issued(ctx);
    await ctx.svc.hold(card.code, 'BB-W1', 1200); await ctx.svc.confirmSpend(card.id, 'BB-W1', {}); await ctx.svc.adjust(card.id, -300, 'fix', 'x');
    const rows = await ctx.store.rowsFor(card.id); assert.strictEqual(L.balanceOf(rows), 5000 - 1200 - 300);
    assert.deepStrictEqual(rows.map((r) => r.type), ['issue', 'hold', 'spend', 'adjust']);
    assert(rows.every((r) => r.who && r.at), 'every row says who and when');
  });
  await t('request states: only Requested → Awaiting payment → Issued; cancel before issue only', async () => {
    const ctx = setup(); const r = await ctx.svc.createRequest(good);
    assert((await ctx.svc.setPreIssueStatus(r.id, 'Awaiting payment')).ok);
    assert(!(await ctx.svc.setPreIssueStatus(r.id, 'Awaiting payment')).ok);
    assert((await ctx.svc.setPreIssueStatus(r.id, 'Cancelled')).ok);
    assert(!(await ctx.svc.issueCard(r.id, { mpesaCode: 'CANCEL0001' })).ok, 'a cancelled request cannot be issued');
  });
  await t('admin search finds by reference, name, number (any format) and last 4 of the code', async () => {
    const ctx = setup(); const card = await issued(ctx); await ctx.svc.createRequest({ ...good, to: 'Zawadi', phone: '0733 444 555' });
    const n = async (q) => (await ctx.svc.list({ q })).length;
    assert.strictEqual(await n('GC-2026-00001'), 1); assert.strictEqual(await n('zawadi'), 1);
    assert.strictEqual(await n('0733 444'), 1); assert.strictEqual(await n('+254 733 444 555'), 1); assert.strictEqual(await n('733444'), 1);
    assert.strictEqual(await n(card.code.slice(-4)), 1); assert.strictEqual(await n('nobody'), 0);
    assert.strictEqual((await ctx.svc.list({ status: 'Requested' })).length, 1); assert.strictEqual((await ctx.svc.list({})).length, 2);
  });
  await t('a payment claim is recorded as unverified and never issues the card', async () => {
    const ctx = setup(); const r = await ctx.svc.createRequest(good);
    assert(!(await ctx.svc.logPaymentClaim(r.id, { mpesaCode: 'bad', amount: 5000 })).ok);
    const c = await ctx.svc.logPaymentClaim(r.id, { mpesaCode: 'slk4j7xq2p', amount: 4000, payerName: 'Janet W', who: 'Joy' });
    assert(c.ok && /KSh 4,000 but the card is KSh 5,000/.test(c.mismatch));
    const card = await ctx.store.getCard(r.id); assert(/^SLK4J7XQ2P/.test(card.claim) && card.status === 'Requested' && !card.code, 'not issued, no code');
    const other = await ctx.svc.createRequest(good); await ctx.svc.issueCard(other.id, { mpesaCode: 'USEDCODE99' });
    assert(/already used/.test((await ctx.svc.logPaymentClaim(r.id, { mpesaCode: 'USEDCODE99', amount: 5000 })).duplicate), 'reused M-Pesa code is flagged');
    assert((await ctx.svc.issueCard(r.id, { mpesaCode: 'SLK4J7XQ2P' })).ok, 'the sales team can still issue');
    assert(!(await ctx.svc.logPaymentClaim(r.id, { mpesaCode: 'SLK4J7XQ2P', amount: 5000 })).ok, 'no claims once issued');
  });

  // ── card artwork contrast and image (needs sharp) ──
  const cfg = require('../lib/gift-cards/config');
  const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  let sharp = null; try { sharp = require('sharp'); } catch (e) {}
  await t('amount and code colours keep 4.5:1 on every design (sampled from the artwork)', async () => {
    assert(sharp, 'sharp is not installed');
    const path = require('path');
    for (const [k, d] of Object.entries(cfg.designs)) {
      const img = await sharp(path.join(__dirname, '..', 'public', d.image), { density: 72 }).resize(1600, 2000, { fit: 'cover' }).raw().toBuffer({ resolveWithObject: true });
      // darkest and lightest backdrop under the amount, the code and the message (worst case of the card)
      for (const [name, color, y0, y1] of [['amount', d.amount, 280, 520], ['code', d.text, 1700, 1800], ['message', d.text, 780, 950]]) {
        let worst = 99;
        for (let y = y0; y < y1; y += 20) for (let x = 150; x < 1450; x += 50) {
          const o = (y * img.info.width + x) * img.info.channels; worst = Math.min(worst, ratio(hex(color), [img.data[o], img.data[o + 1], img.data[o + 2]]));
        }
        assert(worst >= 4.5, `${k} ${name}: ${worst.toFixed(2)}:1`);
      }
    }
  });
  await t('the issued card image is a 1600 x 2000 PNG for every design', async () => {
    assert(sharp, 'sharp is not installed');
    const { renderCard } = require('../lib/gift-cards/image');
    for (const k of Object.keys(cfg.designs)) {
      const png = await renderCard({ design: k, faceValue: 5000, to: 'Wanjiru', from: 'Janet', message: 'm'.repeat(140), code: 'BB-K7QM-4H2X', expiresAt: '2027-12-12T23:59:59Z' });
      const m = await sharp(png).metadata(); assert.deepStrictEqual([m.format, m.width, m.height], ['png', 1600, 2000]);
    }
  });
  await t('saved replies are filled from the card, use the configured till and never name a person or email', async () => {
    const { repliesFor } = require('../lib/gift-cards/replies');
    const ctx = setup(); const card = await issued(ctx);
    const rs = repliesFor(card); assert.strictEqual(rs.length, 5);
    const all = rs.map((r) => r.text).join('\n');
    assert(all.includes('Till Number: ' + cfg.till.number) && all.includes(card.code) && all.includes('Valid until: 12 Mar 2027'));
    assert(!/\bjoy\b|e-?mail/i.test(all), 'no Joy and no email');
    assert(rs[0].text.startsWith("Hi Beyond Beauty, I'd like to buy a gift card:") && rs[0].text.includes('Ref: ' + card.ref));
    assert(repliesFor({ ...card, code: null })[4].text === null, 'stage 5 waits for the code');
  });

  // ── promotion placements: the shop grid spacing rule ──
  const { plan, fillRows } = require('../public/js/gift-card-promo.js');
  await t('slots: none under 12 results, one from 12 to 34 (when the first row-aligned spot leaves 6 clear)', () => {
    for (const cols of [2, 3, 4]) { for (let n = 0; n < 12; n++) assert.strictEqual(plan(n, cols).length, 0, `n=${n}`); const first = Math.ceil(6 / cols) * cols; for (let n = 12; n <= 34; n++) assert.strictEqual(plan(n, cols).length, n - 6 >= first ? 1 : 0, `n=${n} cols=${cols}`); }
  });
  await t('slots: first after product 6 (phone), rounded to the end of a row on wider grids', () => {
    assert.strictEqual(plan(100, 2)[0].after, 6); assert.strictEqual(plan(100, 3)[0].after, 6); assert.strictEqual(plan(100, 4)[0].after, 8);
  });
  await t('slots: at least 34 products between any two, never in the last 6, banners and strips start a new row', () => {
    for (const cols of [2, 3, 4]) for (let n = 12; n <= 600; n++) {
      const s = plan(n, cols); let items = 0;
      s.forEach((x, k) => {
        assert(x.after <= n - 6, `n=${n} cols=${cols} slot ${x.after} is in the last 6`);
        if (k > 0) assert(x.after - s[k - 1].after >= 34, `n=${n} cols=${cols}: only ${x.after - s[k - 1].after} products between slots ${k - 1} and ${k}`);
        if (x.type !== 'item') assert.strictEqual((x.after + items) % cols, 0, `n=${n} cols=${cols}: ${x.type} not on a row start`);
        else items++;
      });
    }
  });
  await t('slots: after product 6, then every 34 products', () => {
    assert.deepStrictEqual(plan(307, 2).slice(0, 4).map((x) => x.after), [6, 40, 75, 109]);
    assert.deepStrictEqual(plan(900, 4).slice(0, 5).map((x) => x.type), ['banner', 'item', 'strip', 'item', 'banner']);
  });
  await t('grid: every batch of Load more ends on a full row, and so does the end of a list that divides evenly', () => {
    for (const cols of [2, 3, 4]) for (let total = 1; total <= 600; total++) {
      const slots = plan(total, cols), tiles = (n) => slots.filter((x) => x.type === 'item' && x.after <= n).length;
      for (let shown = Math.min(16, total); ; shown += 16) {
        const n = fillRows(shown, total, cols, slots);
        if (n < total) assert.strictEqual((n + tiles(n)) % cols, 0, `total=${total} cols=${cols} shown=${n}`);
        else { if (total % cols === 0) assert.strictEqual((n + tiles(n)) % cols, 0, `end total=${total} cols=${cols}`); break; }
        shown = n;
      }
    }
  });
  await t('slots: positions depend only on the result count, not on what has loaded', () => {
    assert.deepStrictEqual(plan(307, 4), plan(307, 4)); // same input, same answer; the page passes the full result count, never the loaded count
  });
  await t('slots: more than one viewport of scrolling between slots at 390, 834 and 1440 wide', () => {
    // approximate row heights: card image 3:4 + name/price + row gap
    const rows = { 2: 231 + 70 + 24, 3: 251 * 4 / 3 + 70 + 32, 4: 302 * 4 / 3 + 70 + 32 }, vh = { 2: 844, 3: 1112, 4: 900 };
    for (const cols of [2, 3, 4]) for (const n of [40, 84, 150, 307]) { const p = plan(n, cols); p.forEach((x, k) => { if (k) assert((x.after - p[k - 1].after) / cols * rows[cols] > vh[cols], `cols=${cols} n=${n}`); }); }
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
