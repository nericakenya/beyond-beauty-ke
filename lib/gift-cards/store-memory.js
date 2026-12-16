// In-memory store with the same interface as store-airtable.js. Used by tests and local development.
module.exports = function memoryStore(now = () => Date.now()) {
  const cards = new Map(), rows = [];
  let n = 0;
  const id = (p) => `${p}${String(++n).padStart(6, '0')}`;
  return {
    kind: 'memory',
    async createCard(c) { const card = { ...c, id: id('card'), createdAt: new Date(now()).toISOString() }; cards.set(card.id, card); return { ...card }; },
    async getCard(i) { const c = cards.get(i); return c ? { ...c } : null; },
    async findByCode(code) { const c = [...cards.values()].find((x) => x.code === code); return c ? { ...c } : null; },
    async findByRef(ref) { const c = [...cards.values()].find((x) => x.ref === ref); return c ? { ...c } : null; },
    async findByMpesa(code) { const c = [...cards.values()].find((x) => x.mpesaCode && x.mpesaCode.toUpperCase() === code.toUpperCase()); return c ? { ...c } : null; },
    async updateCard(i, patch) { const c = cards.get(i); Object.assign(c, patch); return { ...c }; },
    async listCards() { return [...cards.values()].map((c) => ({ ...c })); },
    async maxSeq(year) { return Math.max(0, ...[...cards.values()].filter((c) => c.year === year).map((c) => c.seq)); },
    async countRef(ref) { return [...cards.values()].filter((c) => c.ref === ref).length; },
    async addRow(r) { const row = { ...r, id: id('row'), at: new Date(now()).toISOString() }; rows.push(row); return { ...row }; },
    async rowsFor(cardId) { return rows.filter((r) => r.cardId === cardId).map((r) => ({ ...r })); },
    async allRows() { return rows.map((r) => ({ ...r })); },
    _rows: rows,
  };
};
