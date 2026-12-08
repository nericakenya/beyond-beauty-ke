#!/usr/bin/env node
/**
 * Re-labels group photos in Airtable "Colour Names" so the shop shows them as the group photo ("All").
 *
 * "Colour Names" is a comma list that lines up with the product's photos in order. A photo that shows
 * several colours together but is tagged with one colour is renamed "All" (the shop treats a name that
 * is not one of the colour options as the group photo). Rules:
 *   1. file name has the word pair / group / all and the photo is tagged with a colour  ->  "All"
 *   2. VISUAL (checked by eye 8 Dec): the explicit fixes in VISUAL below.
 *
 *   node scripts/label-group-photos.js            dry run: prints every change, writes nothing
 *   node scripts/label-group-photos.js --apply    writes the changes (a backup of the old values is saved first)
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const APPLY = process.argv.includes('--apply');
const URL = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/${process.env.AIRTABLE_TABLE_ID}`;
const H = { Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}` };

// index (0-based, same order as the photos) -> new label
const VISUAL = {
  recXW3N8Z9sC3CLTj: { 1: 'All', 2: 'Light Pink', 3: 'Light Pink' },   // Mia Mini Bag: black + pink together; the last two are pink-only
  rec5dFC9aaDLdYC9D: { 4: 'All' },                                       // Rapunzel Rope Bag: white and black side by side
  rec3sGLjKIQWjRcTg: { 1: 'Black' },                                     // Quilted Jewel Box: "Black-Open" was tagged White
};
const word = (w, t) => new RegExp('(^|[^a-z])' + w + '([^a-z]|$)', 'i').test(t);

(async () => {
  const recs = [];
  let offset;
  do {
    const r = await axios.get(URL, { headers: H, params: { 'fields[]': ['Product Name', 'Colour Names', 'Primary Image URL'], pageSize: 100, ...(offset ? { offset } : {}) } });
    recs.push(...r.data.records); offset = r.data.offset;
  } while (offset);

  const changes = [];
  for (const rec of recs) {
    const files = (rec.fields['Primary Image URL'] || []).map(a => a.filename || '');
    const old = (rec.fields['Colour Names'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (new Set(old).size < 2 && !VISUAL[rec.id]) continue;
    const next = old.slice();
    const notes = [];
    files.forEach((f, i) => {
      if (i < old.length && old[i] !== 'All' && (word('pair', f) || word('group', f) || word('all', f))) { next[i] = 'All'; notes.push(`#${i} ${f}: ${old[i]} → All`); }
    });
    for (const [i, label] of Object.entries(VISUAL[rec.id] || {})) {
      const k = Number(i);
      if (next[k] !== label) { notes.push(`#${k} ${files[k]}: ${next[k] || '(untagged)'} → ${label} (checked by eye)`); next[k] = label; }
    }
    if (notes.length) changes.push({ id: rec.id, name: rec.fields['Product Name'], old: old.join(', '), next: next.join(', '), notes });
  }

  changes.forEach(c => console.log(`\n${c.id}  ${c.name}\n  ${c.notes.join('\n  ')}`));
  console.log(`\n${changes.length} products would change.`);
  if (!APPLY) return console.log('Dry run: nothing written. Add --apply to write.');

  const backup = path.join(__dirname, `colour-names-backup-${new Date().toISOString().slice(0, 10)}.json`);
  fs.writeFileSync(backup, JSON.stringify(changes.map(c => ({ id: c.id, name: c.name, 'Colour Names': c.old })), null, 2));
  console.log('Backup of old values:', backup);
  for (let i = 0; i < changes.length; i += 10) {
    const batch = changes.slice(i, i + 10).map(c => ({ id: c.id, fields: { 'Colour Names': c.next } }));
    await axios.patch(URL, { records: batch }, { headers: H });
  }
  console.log('Written.');
})().catch(e => { console.error(e.response?.data || e.message); process.exit(1); });
