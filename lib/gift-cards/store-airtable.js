// Airtable store: two tables, "Gift Cards" and "Gift Card Ledger" (see scripts/create-gift-card-tables.js).
// A ledger row's time is Airtable's own record creation time, so every writer shares one clock.
const axios = require('axios');
const cfg = require('./config');

const BASE = () => `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}`;
const headers = () => ({ Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}`, 'Content-Type': 'application/json' });
const url = (t) => `${BASE()}/${encodeURIComponent(t)}`;
const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const toCard = (r) => { const f = r.fields; return {
  id: r.id, ref: f['Ref'], seq: f['Seq'], year: f['Year'], code: f['Code'] || null, design: f['Design'], faceValue: f['Face Value'],
  status: f['Status'], to: f['To'], from: f['From'], message: f['Message'] || '', phone: f['Buyer WhatsApp'], mpesaCode: f['M-Pesa Code'] || null,
  claim: f['Payment Claim'] || null, issuedAt: f['Issued At'] || null, expiresAt: f['Expires At'] || null, issuedBy: f['Issued By'] || null, createdAt: r.createdTime }; };
const fromCard = (c) => { const f = {};
  const map = { ref: 'Ref', seq: 'Seq', year: 'Year', code: 'Code', design: 'Design', faceValue: 'Face Value', status: 'Status', to: 'To', from: 'From',
    message: 'Message', phone: 'Buyer WhatsApp', mpesaCode: 'M-Pesa Code', claim: 'Payment Claim', issuedAt: 'Issued At', expiresAt: 'Expires At', issuedBy: 'Issued By' };
  for (const k of Object.keys(c)) if (map[k] && c[k] !== undefined && c[k] !== null) f[map[k]] = c[k];
  return f; };
const toRow = (r) => { const f = r.fields; return { id: r.id, cardId: f['Card ID'], type: f['Type'], amount: f['Amount'], orderRef: f['Order Ref'] || null, note: f['Note'] || '', who: f['Who'] || '', at: r.createdTime }; };

async function all(table, params) {
  const out = []; let offset;
  do {
    const { data } = await axios.get(url(table), { headers: headers(), params: { pageSize: 100, ...params, ...(offset ? { offset } : {}) } });
    out.push(...data.records); offset = data.offset;
  } while (offset);
  return out;
}
const one = async (table, formula) => (await all(table, { filterByFormula: formula, maxRecords: 1 }))[0] || null;

module.exports = function airtableStore() {
  const T = cfg.tables;
  return {
    kind: 'airtable',
    async createCard(c) { const { data } = await axios.post(url(T.cards), { fields: fromCard(c), typecast: true }, { headers: headers() }); return toCard(data); },
    async getCard(id) { try { const { data } = await axios.get(`${url(T.cards)}/${id}`, { headers: headers() }); return toCard(data); } catch (e) { if (e.response && e.response.status === 404) return null; throw e; } },
    async findByCode(code) { const r = await one(T.cards, `{Code}="${q(code)}"`); return r && toCard(r); },
    async findByRef(ref) { const r = await one(T.cards, `{Ref}="${q(ref)}"`); return r && toCard(r); },
    async findByMpesa(code) { const r = await one(T.cards, `UPPER({M-Pesa Code})="${q(code.toUpperCase())}"`); return r && toCard(r); },
    async updateCard(id, patch) { const { data } = await axios.patch(`${url(T.cards)}/${id}`, { fields: fromCard(patch), typecast: true }, { headers: headers() }); return toCard(data); },
    async listCards() { return (await all(T.cards, { 'sort[0][field]': 'Seq', 'sort[0][direction]': 'desc' })).map(toCard); },
    async maxSeq(year) { const r = await all(T.cards, { filterByFormula: `{Year}=${Number(year)}`, 'sort[0][field]': 'Seq', 'sort[0][direction]': 'desc', maxRecords: 1 }); return r.length ? r[0].fields['Seq'] : 0; },
    async countRef(ref) { return (await all(T.cards, { filterByFormula: `{Ref}="${q(ref)}"` })).length; },
    async addRow(r) {
      const f = { 'Card ID': r.cardId, Type: r.type, Amount: r.amount, 'Order Ref': r.orderRef || '', Note: r.note || '', Who: r.who || '' };
      const { data } = await axios.post(url(T.ledger), { fields: f, typecast: true }, { headers: headers() }); return toRow(data);
    },
    async allRows() { return (await all(T.ledger)).map(toRow); },
    async rowsFor(cardId) { return (await all(T.ledger, { filterByFormula: `{Card ID}="${q(cardId)}"` })).map(toRow); },
  };
};
