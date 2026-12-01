// One-time "Connect WhatsApp" page (/connect): Meta Embedded Signup with WhatsApp Business app
// onboarding (coexistence), so the business number keeps working in the WhatsApp Business app
// while Joy receives the same chats through the Cloud API.
//
// Needs META_APP_ID and META_ES_CONFIG_ID (the Facebook Login for Business configuration ID), and
// TEST_CHAT_KEY to open the page. After the flow, the server:
//   1. exchanges the code for a business token (never stored or shown),
//   2. subscribes Joy's app to the Messaging account's webhooks,
//   3. starts the contacts + chat-history sync, which Meta requires within 24 hours,
//   4. reports the new phone number ID (set it as META_PHONE_NUMBER_ID on Railway).
// The phone number is NOT registered: coexistence numbers are already registered.
const express = require('express');
const { config } = require('./config');
const { notifyAdmins } = require('./notify');

const graph = path => `https://graph.facebook.com/${config.meta.graphVersion}/${path}`;

async function call(method, path, token, body) {
  const res = await fetch(graph(path), {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  return res.ok ? { ok: true, data } : { ok: false, error: data.error?.message || `HTTP ${res.status}` };
}

const page = ({ appId, configId, version }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect WhatsApp to Joy</title>
<style>body{font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#111;line-height:1.5}
button{background:#1877f2;border:0;border-radius:6px;color:#fff;cursor:pointer;font-size:16px;font-weight:600;padding:12px 24px}
input{padding:8px;border:1px solid #ccc;border-radius:6px;width:220px} pre{background:#f4f4f4;padding:12px;border-radius:6px;white-space:pre-wrap;font-size:13px}</style></head>
<body>
<h1>Connect WhatsApp to Joy</h1>
<p>Use this once. Keep the WhatsApp Business app open on the phone with the business number.
In the pop-up, choose <b>connect your existing WhatsApp Business app</b>, confirm on the phone and allow chat history sharing.</p>
<p><input id="key" type="password" placeholder="Test key"></p>
<p><button id="go" disabled>Loading…</button></p>
<pre id="log">Waiting…</pre>
<script async defer crossorigin="anonymous" src="https://connect.facebook.net/en_US/sdk.js"></script>
<script>
const log = t => { const el = document.getElementById('log'); el.textContent = (el.textContent === 'Waiting…' ? '' : el.textContent + '\\n') + t; };
let session = null, code = null, sent = false;
window.fbAsyncInit = function () {
  FB.init({ appId: '${appId}', autoLogAppEvents: true, xfbml: true, version: '${version}' });
  const b = document.getElementById('go'); b.disabled = false; b.textContent = 'Connect WhatsApp';
};
window.addEventListener('message', (event) => {
  if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
  let data = event.data;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
  if (!data || data.type !== 'WA_EMBEDDED_SIGNUP') return;
  log('Meta says: ' + data.event + ' ' + JSON.stringify(data.data || {}));
  if (String(data.event).startsWith('FINISH')) { session = { ...data.data, event: data.event }; finish(); }
});
function finish(force) {
  if (sent || !code || (!session && !force)) return;
  sent = true;
  log(session ? 'Finishing the connection on Joy’s server…' : 'No details from the pop-up — Joy’s server will look them up…');
  fetch('/connect/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: document.getElementById('key').value, code, session }) })
    .then(r => r.json()).then(r => log(JSON.stringify(r, null, 2))).catch(e => log('Error: ' + e.message));
}
document.getElementById('go').onclick = () => {
  if (!document.getElementById('key').value) { log('Enter the test key first.'); return; }
  if (code) { log('Already signed in once — reload the page to start again.'); return; }
  FB.login((response) => {
    if (response.authResponse) { code = response.authResponse.code; log('Got the sign-in code.'); finish(); setTimeout(() => finish(true), 6000); }
    else log('Pop-up closed without finishing: ' + JSON.stringify(response));
  }, {
    config_id: '${configId}',
    response_type: 'code',
    override_default_response_type: true,
    // Embedded Signup v5: WhatsApp Business app onboarding (coexistence) is on by default
    extras: { setup: {}, version: 'v5' },
  });
};
</script></body></html>`;

function mount(app, keyOk) {
  const ready = () => config.testChatKey && config.meta.appId && config.meta.esConfigId && config.meta.appSecret;

  app.get('/connect', (_req, res) => {
    if (!ready()) return res.status(404).send('Connect page is off (needs TEST_CHAT_KEY, META_APP_ID, META_ES_CONFIG_ID, META_APP_SECRET).');
    res.type('html').send(page({ appId: config.meta.appId, configId: config.meta.esConfigId, version: config.meta.graphVersion }));
  });

  app.post('/connect/complete', express.json(), async (req, res) => {
    const { key, code, session } = req.body || {};
    if (!keyOk(key)) return res.status(401).json({ error: 'Wrong test key' });
    if (!ready() || !code) return res.status(400).json({ error: 'Missing sign-in code' });
    // v5 returns messaging_account_ids (the old waba_id values); v4 returned waba_id
    let wabaId = session?.messaging_account_ids?.[0] || session?.waba_id || null;
    let phoneId = session?.phone_number_id || null;
    const out = { messaging_account_id: wabaId, phone_number_id: phoneId, on_business_app: session?.is_on_biz_app ?? null, event: session?.event || null, steps: {} };
    if (session?.is_on_biz_app === false) out.warning = 'Meta reports this number is NOT on the WhatsApp Business app (no coexistence).';

    // 1. code → business token (lives only in memory for these calls)
    // The JS SDK's code is tied to a redirect address Meta doesn't tell us; try the usual ones.
    const host = req.get('x-forwarded-host') || req.get('host');
    let tj = {}, tr = { status: 0 };
    for (const redirect of [null, `https://${host}/connect`, `https://${host}/connect/`, `https://${host}/`, '']) {
      const p = new URLSearchParams({ client_id: config.meta.appId, client_secret: config.meta.appSecret, code });
      if (redirect !== null) p.set('redirect_uri', redirect);
      tr = await fetch(`${graph('oauth/access_token')}?${p}`, { signal: AbortSignal.timeout(30000) });
      tj = await tr.json().catch(() => ({}));
      if (tj.access_token || !/redirect_uri/i.test(tj.error?.message || '')) break;
    }
    if (!tj.access_token) {
      out.steps.token = `failed: ${tj.error?.message || tr.status}`;
      console.error('[connect]', out);
      return res.status(502).json(out);
    }
    const token = tj.access_token;
    out.steps.token = 'ok';

    // No details from the pop-up: find the Messaging account and number this sign-in was granted
    if (!wabaId || !phoneId) {
      const dbg = await call('GET', `debug_token?input_token=${encodeURIComponent(token)}`, `${config.meta.appId}|${config.meta.appSecret}`);
      const scopes = dbg.ok ? dbg.data.data?.granular_scopes || [] : [];
      const ids = scopes.find(s => s.scope === 'whatsapp_business_management')?.target_ids
        || scopes.find(s => s.scope === 'whatsapp_business_messaging')?.target_ids || [];
      out.granted_accounts = ids;
      if (!wabaId) wabaId = ids[ids.length - 1] || null;
      if (wabaId && !phoneId) {
        const nums = await call('GET', `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,platform_type,status`, token);
        out.numbers_found = nums.ok ? nums.data.data : nums.error;
        const list = nums.ok ? nums.data.data || [] : [];
        phoneId = (list.find(n => String(n.display_phone_number).replace(/\D/g, '').endsWith('114481515')) || list[0])?.id || null;
      }
      out.messaging_account_id = wabaId;
      out.phone_number_id = phoneId;
      if (!wabaId || !phoneId) {
        out.error = 'Signed in, but Meta did not grant a WhatsApp number. The pop-up was probably closed before the WhatsApp steps were finished — reload and try again.';
        console.error('[connect]', JSON.stringify(out));
        return res.status(400).json(out);
      }
    }

    // 2. webhooks for this Messaging account → Joy's app
    const sub = await call('POST', `${wabaId}/subscribed_apps`, token);
    out.steps.subscribe_webhooks = sub.ok ? 'ok' : `failed: ${sub.error}`;

    // 3. contacts + chat history sync (Meta requires it within 24 h of onboarding; once only)
    for (const syncType of ['smb_app_state_sync', 'history']) {
      const r = await call('POST', `${phoneId}/smb_app_data`, token, { messaging_product: 'whatsapp', sync_type: syncType });
      out.steps[`sync_${syncType}`] = r.ok ? `ok (request ${r.data.request_id || '?'})` : `failed: ${r.error}`;
    }

    // 4. confirm the number is on both the app and the Cloud API
    const st = await call('GET', `${phoneId}?fields=display_phone_number,verified_name,is_on_biz_app,platform_type,status`, token);
    out.number = st.ok ? st.data : `check failed: ${st.error}`;
    out.next = `On Railway set META_PHONE_NUMBER_ID=${phoneId}`;

    console.log('[connect] done', JSON.stringify(out));
    notifyAdmins(`WhatsApp connected to Joy.\nPhone number ID: ${phoneId}\nMessaging account: ${wabaId}\n${Object.entries(out.steps).map(([k, v]) => `${k}: ${v}`).join('\n')}`).catch(() => {});
    res.json(out);
  });
}

module.exports = { mount };
