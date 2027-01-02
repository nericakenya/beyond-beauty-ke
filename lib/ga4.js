// GA4 (Google Analytics 4) numbers for the Control Hub. Read-only.
// Talks to the GA4 Data API with a service account (no extra npm packages: JWT signed with node crypto).
//   GA4_PROPERTY_ID            numeric property id (Beyond Beauty: 535621318, NOT the G-... measurement id)
// Sign in ONE of two ways:
//   A) service account:  GA4_SERVICE_ACCOUNT_JSON   key file contents (raw JSON or base64); its email must be a Viewer in GA4
//   B) your own Google login (OAuth):  GA4_OAUTH_CLIENT_ID, GA4_OAUTH_CLIENT_SECRET, GA4_OAUTH_REFRESH_TOKEN
//      (get the refresh token once with scripts/ga4-oauth-setup.js). Reads GA4 as the Google user who signed in.
// If both are set, OAuth is used.
// shapeGa4() is pure (tested in scripts/test-hub.js); fetchGa4() does the network calls.
const crypto = require('crypto');
const axios = require('axios');

const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const RANGE = { startDate: '27daysAgo', endDate: 'today' }; // 28 days incl. today, same as GA4's "Last 28 days"
const FUNNEL_EVENTS = ['view_item', 'add_to_cart', 'begin_checkout', 'purchase']; // pushed by public/js/tracking.js via GTM
// A separate path to ordering, not a funnel step. The site pushes 'whatsapp_lead'; Tag Manager
// records it in GA4 as 'generate_lead'. The page still reads it as 'whatsapp_lead'.
const WHATSAPP_EVENT = 'generate_lead';
const PAID = { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { value: 'Paid Social' } } };

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const b64url = (b) => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

function parseCredentials(raw) {
  if (!raw) return null;
  let text = String(raw).trim();
  if (!text.startsWith('{')) { try { text = Buffer.from(text, 'base64').toString('utf8'); } catch (_) { return null; } }
  try {
    const c = JSON.parse(text);
    if (!c.client_email || !c.private_key) return null;
    return { client_email: c.client_email, private_key: String(c.private_key).replace(/\\n/g, '\n') };
  } catch (_) { return null; }
}

function oauthCreds(env) {
  const id = env.GA4_OAUTH_CLIENT_ID, secret = env.GA4_OAUTH_CLIENT_SECRET, refresh = env.GA4_OAUTH_REFRESH_TOKEN;
  return id && secret && refresh ? { id: String(id).trim(), secret: String(secret).trim(), refresh: String(refresh).trim() } : null;
}

async function oauthAccessToken(o) {
  if (token.value && token.kind === 'oauth' && Date.now() < token.exp - 60000) return token.value;
  const { data } = await axios.post('https://oauth2.googleapis.com/token',
    new URLSearchParams({ grant_type: 'refresh_token', client_id: o.id, client_secret: o.secret, refresh_token: o.refresh }).toString(),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 });
  token = { value: data.access_token, exp: Date.now() + num(data.expires_in) * 1000, kind: 'oauth' };
  return token.value;
}

let token = { value: null, exp: 0, kind: null };
async function accessToken(cred) {
  if (token.value && token.kind === 'sa' && Date.now() < token.exp - 60000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: cred.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = b64url(crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(cred.private_key));
  const { data } = await axios.post('https://oauth2.googleapis.com/token',
    new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }).toString(),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 });
  token = { value: data.access_token, exp: Date.now() + num(data.expires_in) * 1000, kind: 'sa' };
  return token.value;
}

// One batch call = five reports. Order matters: shapeGa4 reads them by position.
function requests() {
  return [
    { dateRanges: [RANGE], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'newUsers' }, { name: 'ecommercePurchases' }, { name: 'purchaseRevenue' }] },
    { dateRanges: [RANGE], dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }, { name: 'ecommercePurchases' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 8 },
    { dateRanges: [RANGE], dimensions: [{ name: 'eventName' }], metrics: [{ name: 'totalUsers' }, { name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: FUNNEL_EVENTS.concat(WHATSAPP_EVENT) } } } },
    { dateRanges: [RANGE], dimensions: [{ name: 'date' }], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }], orderBys: [{ dimension: { dimensionName: 'date' } }] },
    { dateRanges: [RANGE], dimensions: [{ name: 'pageTitle' }], metrics: [{ name: 'screenPageViews' }], orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }], limit: 6 },
  ];
}

// Second batch (the API allows five reports per call): visitors who arrived from paid social.
function requestsPaid() {
  return [
    { dateRanges: [RANGE], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }], dimensionFilter: PAID },
    { dateRanges: [RANGE], dimensions: [{ name: 'eventName' }], metrics: [{ name: 'totalUsers' }, { name: 'eventCount' }], dimensionFilter: { andGroup: { expressions: [PAID, { filter: { fieldName: 'eventName', inListFilter: { values: FUNNEL_EVENTS.concat(WHATSAPP_EVENT) } } }] } } },
    { dateRanges: [RANGE], dimensions: [{ name: 'date' }], metrics: [{ name: 'sessions' }], dimensionFilter: PAID, orderBys: [{ dimension: { dimensionName: 'date' } }] },
  ];
}

const rows = (report) => (report && report.rows) || [];
const dim = (r, i = 0) => (r.dimensionValues && r.dimensionValues[i] ? r.dimensionValues[i].value : '');
const met = (r, i = 0) => num(r.metricValues && r.metricValues[i] ? r.metricValues[i].value : 0);

// reports: the `reports` array from batchRunReports. Returns what the page renders.
function shapeGa4(reports, propertyId, paidReports) {
  const [totals, channels, funnel, daily, pages] = reports || [];
  const t = rows(totals)[0];
  const byEvent = new Map(rows(funnel).map(r => [dim(r), { users: met(r, 0), events: met(r, 1) }]));
  return {
    connected: true,
    propertyId: String(propertyId),
    range: 'Last 28 days',
    totals: t ? { sessions: met(t, 0), users: met(t, 1), newUsers: met(t, 2), purchases: met(t, 3), revenue: met(t, 4) } : { sessions: 0, users: 0, newUsers: 0, purchases: 0, revenue: 0 },
    channels: rows(channels).map(r => ({ name: dim(r) || '(not set)', sessions: met(r, 0), purchases: met(r, 1) })),
    funnel: FUNNEL_EVENTS.map(e => ({ event: e, users: (byEvent.get(e) || {}).users || 0, events: (byEvent.get(e) || {}).events || 0 })),
    daily: rows(daily).map(r => { const d = dim(r); return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, sessions: met(r, 0), users: met(r, 1) }; }),
    pages: rows(pages).map(r => ({ title: dim(r), views: met(r, 0) })),
    whatsapp: byEvent.get(WHATSAPP_EVENT) || { users: 0, events: 0 },
    paid: paidReports ? shapePaid(paidReports) : null,
  };
}

function shapePaid(reports) {
  const [tot, ev, daily] = reports || [];
  const t = rows(tot)[0], byEvent = new Map(rows(ev).map(r => [dim(r), { users: met(r, 0), events: met(r, 1) }]));
  return {
    sessions: t ? met(t, 0) : 0,
    users: t ? met(t, 1) : 0,
    funnel: FUNNEL_EVENTS.concat(WHATSAPP_EVENT).map(e => ({ event: e === WHATSAPP_EVENT ? 'whatsapp_lead' : e, users: (byEvent.get(e) || {}).users || 0, events: (byEvent.get(e) || {}).events || 0 })),
    daily: rows(daily).map(r => { const d = dim(r); return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, sessions: met(r, 0) }; }),
  };
}

function configured(env = process.env) {
  return Boolean(env.GA4_PROPERTY_ID && (env.GA4_SERVICE_ACCOUNT_JSON || oauthCreds(env)));
}

async function fetchGa4(env = process.env) {
  if (!configured(env)) return { connected: false, reason: 'GA4 env vars not set' };
  const o = oauthCreds(env);
  let cred = null;
  if (!o) {
    cred = parseCredentials(env.GA4_SERVICE_ACCOUNT_JSON);
    if (!cred) return { connected: false, reason: 'GA4_SERVICE_ACCOUNT_JSON is not a valid service-account key' };
  }
  const propertyId = String(env.GA4_PROPERTY_ID).replace(/\D/g, '');
  const bearer = o ? await oauthAccessToken(o) : await accessToken(cred);
  const { data } = await axios.post(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:batchRunReports`,
    { requests: requests() }, { headers: { Authorization: `Bearer ${bearer}` }, timeout: 20000 });
  let paid = null;
  try { // the paid-social report is an extra: if it fails the rest of the analytics still load
    const r2 = await axios.post(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:batchRunReports`,
      { requests: requestsPaid() }, { headers: { Authorization: `Bearer ${bearer}` }, timeout: 20000 });
    paid = r2.data.reports;
  } catch (e) { paid = null; }
  return shapeGa4(data.reports, propertyId, paid);
}

module.exports = { fetchGa4, shapeGa4, parseCredentials, oauthCreds, configured, requests, requestsPaid, FUNNEL_EVENTS };
