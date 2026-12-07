/**
 * Server-side partials for the plain-HTML pages (no build step, no template engine).
 *
 * A page contains a marker such as   <!--include:header-->   and the server replaces it with
 * the contents of partials/header.html before the page is sent. This lets the header, menu
 * drawer, bag panel and footer live in ONE place instead of five copies.
 *
 * Opt-in and safe: a page without markers is served exactly as before (same static-file
 * headers). Partials may include other partials (up to 3 levels deep).
 *
 * Wiring (server.js): app.use(includes.middleware({ publicDir })) BEFORE express.static.
 * It covers (a) files served by express.static and (b) res.sendFile() calls on .html files.
 * Code that reads an HTML file itself (the /product route) should call includes.expand(html).
 */
const fs = require('fs');
const path = require('path');

const MARKER = /<!--include:([a-z0-9][a-z0-9-]*)-->/g;
const MAX_DEPTH = 3;

function create({ partialsDir, publicDir }) {
  const partialCache = new Map(); // name -> { mtimeMs, html }
  const pageCache = new Map();    // file -> { mtimeMs, hasMarker }

  function readPartial(name) {
    const file = path.join(partialsDir, name + '.html');
    const mtimeMs = fs.statSync(file).mtimeMs; // throws if missing: fail loudly, not silently blank
    const hit = partialCache.get(name);
    if (hit && hit.mtimeMs === mtimeMs) return hit.html;
    const html = fs.readFileSync(file, 'utf8');
    partialCache.set(name, { mtimeMs, html });
    return html;
  }

  function expand(html, depth = 0) {
    if (depth >= MAX_DEPTH) return html;
    return html.replace(MARKER, (_, name) => expand(readPartial(name), depth + 1));
  }

  function hasMarker(file) {
    let st;
    try { st = fs.statSync(file); } catch { return false; }
    if (!st.isFile()) return false;
    const hit = pageCache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs) return hit.hasMarker;
    const found = /<!--include:[a-z0-9-]+-->/.test(fs.readFileSync(file, 'utf8'));
    pageCache.set(file, { mtimeMs: st.mtimeMs, hasMarker: found });
    return found;
  }

  function send(res, file) {
    const html = expand(fs.readFileSync(file, 'utf8'));
    res.type('html').send(html);
  }

  function middleware() {
    return (req, res, next) => {
      // (b) res.sendFile(<page>.html)
      const original = res.sendFile.bind(res);
      res.sendFile = function (file, ...rest) {
        if (typeof file === 'string' && file.endsWith('.html') && hasMarker(file)) {
          try { return send(res, file); } catch (e) { return next(e); }
        }
        return original(file, ...rest);
      };
      // (a) pages that express.static would serve: "/", "/x.html", "/dir/"
      if (req.method === 'GET' || req.method === 'HEAD') {
        let p;
        try { p = decodeURIComponent(req.path); } catch { return next(); }
        if (p.endsWith('/')) p += 'index.html';
        if (p.endsWith('.html')) {
          const file = path.join(publicDir, p);
          if (file.startsWith(publicDir + path.sep) && hasMarker(file)) {
            try { return send(res, file); } catch (e) { return next(e); }
          }
        }
      }
      next();
    };
  }

  return { expand, middleware };
}

module.exports = { create, MARKER };
