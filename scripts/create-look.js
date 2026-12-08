#!/usr/bin/env node
/**
 * Creates one Buy the Look record in Airtable "Looks" (and uploads its photo(s)).
 *   node scripts/create-look.js <spec.json>
 * spec: { name, slug, hero: "recProduct", items: ["recVariant", ...], status: "Draft|Preview|Live",
 *         focus: "50% 35%", images: [ "/abs/path.jpg", ... ] }   (photos are resized to 1200x1600 JPEG)
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const axios = require('axios');
const sharp = require('../bb-photo-pipeline/node_modules/sharp');
const B = process.env.AIRTABLE_BASE_ID, T = process.env.AIRTABLE_TOKEN;
const H = { Authorization: `Bearer ${T}`, 'Content-Type': 'application/json' };
(async () => {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const meta = await axios.get(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: H });
  const looks = meta.data.tables.find(t => t.name === 'Looks');
  const imgField = looks.fields.find(f => f.name === 'Look Image').id;
  const rec = await axios.post(`https://api.airtable.com/v0/${B}/${looks.id}`, { fields: {
    'Look Name': spec.name, Slug: spec.slug, 'Hero Product': [spec.hero], Items: spec.items,
    Status: spec.status, 'Photo Focus': spec.focus || '50% 35%',
  } }, { headers: H });
  const id = rec.data.id;
  for (const file of spec.images) {
    const buf = await sharp(file).rotate().resize(1200, 1600, { fit: 'cover', position: 'centre' }).jpeg({ quality: 90 }).toBuffer();
    const r = await fetch(`https://content.airtable.com/v0/${B}/${id}/${imgField}/uploadAttachment`, { method: 'POST', headers: H, body: JSON.stringify({ contentType: 'image/jpeg', filename: require('path').basename(file), file: buf.toString('base64') }) });
    if (!r.ok) throw new Error(await r.text());
    console.log('uploaded', require('path').basename(file));
  }
  const out = (await axios.get(`https://api.airtable.com/v0/${B}/${looks.id}/${id}`, { headers: H })).data.fields;
  console.log(id, out['Look Name'], '|', out.Slug, '|', out.Status, '| focus', out['Photo Focus'], '| items', (out.Items || []).length, '| hero', (out['Hero Product'] || []).join(), '| images', (out['Look Image'] || []).map(a => a.filename + ' ' + a.width + 'x' + a.height).join(', '));
})().catch(e => { console.error(e.response?.data || e.message); process.exit(1); });
