// Tests lib/includes.js against a temporary site: node scripts/test-includes.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const express = require('express');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-inc-'));
const pub = path.join(dir, 'public'), par = path.join(dir, 'partials');
fs.mkdirSync(path.join(pub, 'sub'), { recursive: true }); fs.mkdirSync(par);
fs.writeFileSync(path.join(par, 'header.html'), '<header>H <!--include:logo--></header>');
fs.writeFileSync(path.join(par, 'logo.html'), '<b>LOGO</b>');
fs.writeFileSync(path.join(pub, 'index.html'), '<body><!--include:header-->home</body>');
fs.writeFileSync(path.join(pub, 'plain.html'), '<body>no markers</body>');
fs.writeFileSync(path.join(pub, 'sub', 'index.html'), '<body><!--include:logo-->sub</body>');
fs.writeFileSync(path.join(pub, 'bad.html'), '<body><!--include:missing--></body>');

const app = express();
app.use(require('../lib/includes').create({ partialsDir: par, publicDir: pub }).middleware());
app.use(express.static(pub));
app.get('/shop', (req, res) => res.sendFile(path.join(pub, 'index.html')));
app.get('/plainroute', (req, res) => res.sendFile(path.join(pub, 'plain.html')));
app.use((err, req, res, next) => res.status(500).send('ERR'));

const get = (p) => new Promise((resolve) => http.get({ port: server.address().port, path: p }, (r) => {
  let b = ''; r.on('data', d => b += d); r.on('end', () => resolve({ status: r.statusCode, body: b, headers: r.headers }));
}));
const server = app.listen(0, async () => {
  try {
    let r = await get('/');            assert.strictEqual(r.body, '<body><header>H <b>LOGO</b></header>home</body>', 'root');
    r = await get('/index.html');      assert.ok(r.body.includes('<b>LOGO</b>'), 'index.html');
    r = await get('/shop');            assert.ok(r.body.includes('<b>LOGO</b>'), 'sendFile route');
    r = await get('/sub/');            assert.strictEqual(r.body, '<body><b>LOGO</b>sub</body>', 'subdir index');
    r = await get('/plain.html');      assert.strictEqual(r.body, '<body>no markers</body>', 'plain via static');
    assert.ok(r.headers['last-modified'] && r.headers.etag, 'plain keeps static caching headers');
    r = await get('/plainroute');      assert.strictEqual(r.body, '<body>no markers</body>', 'plain via sendFile');
    r = await get('/bad.html');        assert.strictEqual(r.status, 500, 'missing partial fails loudly');
    r = await get('/..%2f..%2fetc/passwd'); assert.notStrictEqual(r.status, 200, 'traversal');
    console.log('includes: all checks passed');
  } catch (e) { console.error('FAIL', e.message); process.exitCode = 1; }
  server.close(); fs.rmSync(dir, { recursive: true, force: true });
});
