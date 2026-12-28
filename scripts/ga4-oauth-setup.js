// One-time: sign in with your Google account and print a refresh token for the Control Hub's GA4 section.
//   GA4_OAUTH_CLIENT_ID=... GA4_OAUTH_CLIENT_SECRET=... node scripts/ga4-oauth-setup.js
// Needs an OAuth client of type "Desktop app" (Google Cloud > APIs & Services > Credentials).
// Opens nothing by itself: it prints a link, you open it, approve "View your Google Analytics data",
// and Google sends the browser back to this script on 127.0.0.1. The token is printed once, not saved.
const http = require('http');
const crypto = require('crypto');
const axios = require('axios');

const id = process.env.GA4_OAUTH_CLIENT_ID, secret = process.env.GA4_OAUTH_CLIENT_SECRET;
if (!id || !secret) { console.error('Set GA4_OAUTH_CLIENT_ID and GA4_OAUTH_CLIENT_SECRET first.'); process.exit(1); }

const state = crypto.randomBytes(16).toString('hex');
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname !== '/') { res.writeHead(404); return res.end(); }
  const done = (msg, code = 200) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(msg); };
  if (u.searchParams.get('error')) { done('Google said: ' + u.searchParams.get('error'), 400); console.error('Cancelled or refused:', u.searchParams.get('error')); return server.close(); }
  if (u.searchParams.get('state') !== state || !u.searchParams.get('code')) return done('Unexpected request', 400);
  try {
    const { data } = await axios.post('https://oauth2.googleapis.com/token', new URLSearchParams({
      code: u.searchParams.get('code'), client_id: id, client_secret: secret,
      redirect_uri: `http://127.0.0.1:${server.address().port}`, grant_type: 'authorization_code',
    }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 });
    done('Done. You can close this tab and go back to the terminal.');
    if (!data.refresh_token) console.error('\nGoogle sent no refresh token. Remove this app at https://myaccount.google.com/permissions and run again.');
    else console.log('\nGA4_OAUTH_REFRESH_TOKEN=' + data.refresh_token + '\n\nPut this (plus the client id and secret) in the server environment. Do not commit it.');
  } catch (e) {
    done('Token exchange failed', 500);
    console.error('Token exchange failed:', e.response ? JSON.stringify(e.response.data) : e.message);
  }
  server.close();
});
server.listen(0, '127.0.0.1', () => {
  const redirect = `http://127.0.0.1:${server.address().port}`;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: id, redirect_uri: redirect, response_type: 'code', scope: 'https://www.googleapis.com/auth/analytics.readonly',
    access_type: 'offline', prompt: 'consent', state,
  });
  console.log('Open this link in the browser where you are signed in to the Google account that owns the GA4 property:\n\n' + url + '\n\nWaiting for Google...');
});
