// The issued card as a PNG, 1600 x 2000 (2x the card shape), generated when the sales team issues the card.
// The artwork is the design's image from config; every word is drawn here, with the site's own fonts,
// so new artwork drops in with no layout change. sharp is loaded on first use, so the rest of the site
// runs even if it is missing on the server.
const path = require('path');
const fs = require('fs');
const cfg = require('./config');
const { formatKsh, formatDate } = require('./rules');

const W = 1600, H = 2000, INSET = 144;
const FONTS = path.join(__dirname, '..', '..', 'public', 'fonts');
const SERIF = { font: 'Cormorant Garamond', fontfile: path.join(FONTS, 'cormorant-garamond.woff2') };
const SERIF_I = { font: 'Cormorant Garamond Italic', fontfile: path.join(FONTS, 'cormorant-garamond-italic.woff2') };
const SANS = { font: 'Jost', fontfile: path.join(FONTS, 'jost.woff2') };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const altText = (card) => `Gift card of ${formatKsh(card.faceValue)} for ${card.to}`;

async function renderCard(card) {
  const sharp = require('sharp');
  const dz = cfg.designs[card.design];
  if (!dz) throw new Error('Unknown design');
  const art = path.join(__dirname, '..', '..', 'public', dz.image.replace(/^\//, ''));
  if (!fs.existsSync(art)) throw new Error('Artwork missing: ' + dz.image);

  // One text block → PNG. size in px (72 dpi), spacing in 1/1000 em for tracked capitals.
  async function text(str, face, { size, color, width = W - INSET * 2, align = 'centre', track = 0, line = 0 }) {
    const span = `<span foreground="${color}" font_size="${size * 1024}"${track ? ` letter_spacing="${Math.round(size * track * 1.024)}"` : ''}>${esc(str)}</span>`;
    const buf = await sharp({ text: { text: span, rgba: true, dpi: 72, width, align, wrap: 'word-char', ...(line ? { spacing: line } : {}), ...face } }).png().toBuffer();
    const m = await sharp(buf).metadata();
    return { input: buf, w: m.width, h: m.height };
  }
  const layers = [];
  let y = INSET + 40;
  const put = (t, x, top) => layers.push({ input: t.input, left: Math.round(x), top: Math.round(top) });
  const centre = (t) => (W - t.w) / 2;

  const tag = await text('GIFT CARD', SANS, { size: 30, color: dz.text, track: 300 }); put(tag, centre(tag), y); y += tag.h + 70;
  const amt = await text(formatKsh(card.faceValue), SERIF, { size: 250, color: dz.amount }); put(amt, centre(amt), y); y += amt.h + 90;
  const forT = await text('For ' + card.to, SERIF_I, { size: 120, color: dz.text }); put(forT, centre(forT), y); y += forT.h + 50;
  if (card.message) {
    const msg = await text('“' + card.message + '”', SERIF_I, { size: 70, color: dz.text, width: 1180, line: -8 }); put(msg, centre(msg), y); y += msg.h + 50;
  }
  const from = await text('WITH LOVE, ' + String(card.from).toUpperCase(), SANS, { size: 34, color: dz.text, track: 150 }); put(from, centre(from), y);

  // Footer, anchored to the bottom: rule, code on the left, validity on the right
  const base = H - INSET;
  const ruleY = base - 215;
  layers.push({ input: await sharp({ create: { width: W - INSET * 2, height: 3, channels: 4, background: dz.accent } }).png().toBuffer(), left: INSET, top: ruleY });
  const lbl = await text('GIFT CODE', SANS, { size: 24, color: dz.text, align: 'left', track: 200, width: 600 }); put(lbl, INSET, ruleY + 30);
  const code = await text(card.code, SANS, { size: 62, color: dz.text, align: 'left', track: 120, width: 900 }); put(code, INSET, ruleY + 30 + lbl.h + 12);
  const valid = await text('Valid until ' + formatDate(card.expiresAt), SANS, { size: 34, color: dz.text, align: 'right', width: 700 }); put(valid, W - INSET - valid.w, ruleY + 38);
  const site = await text('beyondbeauty.co.ke', SANS, { size: 34, color: dz.text, align: 'right', width: 700 }); put(site, W - INSET - site.w, ruleY + 38 + valid.h + 10);

  const bg = await sharp(art, { density: 144 }).resize(W, H, { fit: 'cover' }).png().toBuffer();
  return sharp(bg).composite(layers).png({ compressionLevel: 9 }).toBuffer();
}

module.exports = { renderCard, altText };
