// Refreshes the Control Hub's stored data (artifact db doc hub/airtable) from Airtable (+ GA4 via the live /api/hub).
// Runs on the owner's Mac from launchd (see ~/Documents/bb-hub-refresh/run.sh). Needs AIRTABLE_TOKEN + AIRTABLE_BASE_ID
// from the shop's .env. GA4 is optional: put HUB_KEY=... in ~/.config/bb-hub/hub.env (chmod 600) to refresh it too;
// without it the stored ga4 section is left exactly as it was.
//   node scripts/hub-refresh.js          write only when the numbers changed
//   node scripts/hub-refresh.js --force  write regardless
//   node scripts/hub-refresh.js --file-only  only build ~/Documents/bb-hub-refresh/hub-airtable.json (a Claude session then writes it
//                                         with db_write_files; an unattended run cannot, because that write needs approval each time)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const axios = require('axios');
const { buildHub } = require('../lib/hub');

const SHOP = path.join(os.homedir(), 'Documents', 'Beyond Beauty KE');
const WORK = path.join(os.homedir(), 'Documents', 'bb-hub-refresh');
const SLUG = '65b7c92a-bd0b-4cc8-afce-701824bfad0b';
const SITE = 'https://beyondbeauty.co.ke';
require('dotenv').config({ path: path.join(SHOP, '.env') });

const log = (m) => console.log(`[${new Date().toISOString()}] ${m}`);
const TABLES = ['Orders', 'Order Items', 'Customers', 'Stock Items', 'Operating Expenses'];

async function fetchAll(table) {
  const records = [];
  let offset;
  do {
    const { data } = await axios.get(`https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/${encodeURIComponent(table)}`, {
      headers: { Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}` }, params: { pageSize: 100, ...(offset ? { offset } : {}) }, timeout: 30000,
    });
    records.push(...data.records);
    offset = data.offset;
  } while (offset);
  return records;
}

function hubKey() {
  try {
    const m = fs.readFileSync(path.join(os.homedir(), '.config', 'bb-hub', 'hub.env'), 'utf8').match(/^HUB_KEY=(.+)$/m);
    return m ? m[1].trim() : '';
  } catch (e) { return ''; }
}

async function liveGa4(key) {
  try {
    const { data } = await axios.get(`${SITE}/api/hub`, { headers: { 'x-hub-key': key }, timeout: 90000 });
    return data.ga4 && data.ga4.connected ? data.ga4 : null;
  } catch (e) { log(`GA4 skipped: ${e.response ? 'HTTP ' + e.response.status : e.message}`); return null; }
}

function claudeBinary() {
  const root = path.join(os.homedir(), '.vscode', 'extensions');
  const dirs = fs.readdirSync(root).filter(d => d.startsWith('anthropic.claude-code-')).sort();
  for (const d of dirs.reverse()) { const p = path.join(root, d, 'resources', 'native-binary', 'claude'); if (fs.existsSync(p)) return p; }
  throw new Error('claude command not found in the VS Code extension folder');
}

(async () => {
  const force = process.argv.includes('--force');
  const [orders, items, customers, stockItems, expenses] = await Promise.all(TABLES.map(fetchAll));
  const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10); // Nairobi date
  const hub = buildHub({ orders, items, customers, stockItems, expenses, today });
  const key = hubKey();
  const ga4 = key ? await liveGa4(key) : null;
  if (ga4) hub.ga4 = ga4;

  const hash = crypto.createHash('sha256').update(JSON.stringify(hub)).digest('hex');
  const hashFile = path.join(WORK, 'last.hash');
  const prev = fs.existsSync(hashFile) ? fs.readFileSync(hashFile, 'utf8') : '';
  if (!force && prev === hash) return log('unchanged, nothing written');

  hub.fetchedAt = new Date().toISOString();
  const file = path.join(WORK, 'hub-airtable.json');
  fs.writeFileSync(file, JSON.stringify(hub), { mode: 0o600 });

  if (process.argv.includes('--file-only')) return log(`file ready: ${file} (${hub.months.length} months, ${hub.grid.length} products${ga4 ? ', GA4 included' : ', no GA4'})`);
  const prompt = `Do exactly two steps and nothing else. 1) Call mcp__claude-artifacts__db_get with slug ${SLUG} and path hub/airtable and note the document's version number. 2) Call mcp__claude-artifacts__db_write_files with slug ${SLUG} and files [{"op":"merge","path":"hub/airtable","file_path":"${file}","ifVersion":<that version>}]. Reply with only the word DONE and the new version number, or FAILED and the error.`;
  const out = execFileSync(claudeBinary(), ['-p', '--model', 'claude-haiku-5-5', '--allowedTools', 'mcp__claude-artifacts__db_get,mcp__claude-artifacts__db_write_files', '--output-format', 'text', prompt], { cwd: WORK, encoding: 'utf8', timeout: 5 * 60 * 1000 }).trim();
  log(`model said: ${out.slice(0, 200)}`);
  if (!/^DONE/i.test(out)) throw new Error('write not confirmed');
  fs.writeFileSync(hashFile, hash);
  log(`written: ${hub.months.length} months, ${hub.grid.length} products${ga4 ? ', GA4 refreshed' : ', GA4 left as is'}`);
})().catch(e => { log(`FAILED: ${e.message}`); process.exit(1); });
