/**
 * Beyond Beauty — site shell behaviour: category row / nav row, mega menu, drawer, search, bag count.
 * Markup comes from partials/header.html and partials/drawer.html (see lib/includes.js).
 * Replaces the copies of this code that lived in index, collection, product and checkout.
 *
 * Page hooks (all optional):
 *   BBShell.onNavigate = (cat, sub, sec) => true   handle a shop link in the page (no reload); return true if handled
 *   BBShell.onSearch   = (query) => true           handle a search in the page; return true if handled
 *   BBShell.setActive(slug)                        highlight a category ('shop-all', 'beauty', ...) or null
 *   BBShell.openSearch() / closeSearch() / openDrawer() / closeDrawer()
 *   document event 'bbshell:layout'                fired when the shell's height changes (search opened or closed)
 * Defaults: navigating goes to /shop/<cat>/<sub>/<sec>; searching goes to /?q=<query>.
 * Existing page code keeps working: it still calls openCartPanel() and updates #cartCount.
 */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CACHE_KEY = 'bb_menu_v2';

  const shell = window.BBShell = {
    tree: [],
    onNavigate: null,
    onSearch: null,
    active: null,
  };

  const url = (cat, sub, sec) => '/shop' + (cat ? '/' + cat : '') + (sub ? '/' + sub : '') + (sec ? '/' + sec : '');
  const isSoon = (x) => x && x.status === 'Coming Soon';
  const secItems = (sub) => (sub.sec || []).map((s) => (typeof s === 'string' ? { name: s, slug: s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), status: 'Enabled' } : s));

  function navigate(cat, sub, sec) {
    shell.closeMega();
    shell.closeDrawer();
    shell.closeSearch();
    if (typeof shell.onNavigate === 'function' && shell.onNavigate(cat, sub, sec) === true) return;
    window.location.href = cat === 'shop-all' ? '/shop' : url(cat, sub, sec);
  }
  shell.navigate = navigate;

  // Links inside the shell are real <a href>; let the page handle plain left-clicks without a reload.
  function interceptLinks(root) {
    root.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-nav]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (typeof shell.onNavigate !== 'function') return; // default: let the browser follow the link
      e.preventDefault();
      const [cat, sub, sec] = a.dataset.nav.split('/');
      navigate(cat, sub, sec);
    });
  }

  // ── Category row, nav row ───────────────────────────────────────────────
  function renderRows() {
    const cats = shell.tree.filter((c) => !isSoon(c));
    if (!cats.length) return; // keep the static fallback links from the partial
    const catLink = (c) => `<a class="bb-catrow__link${c.slug === 'sale' ? ' bb-catrow__link--sale' : ''}" href="${url(c.slug)}" data-cat="${esc(c.slug)}" data-nav="${esc(c.slug)}">${esc(c.name)}${c.slug === 'sale' ? ' ✦' : ''}</a>`;
    $('#bbCatLinks').innerHTML = cats.map(catLink).join('');

    const nav = $('#bbNav');
    nav.innerHTML = `<a class="bb-nav__link" href="/shop" data-cat="shop-all" data-nav="shop-all">Shop all</a>` + cats.map((c) => {
      const sale = c.slug === 'sale';
      if (c.subs && c.subs.length) {
        return `<button class="bb-nav__link" type="button" data-cat="${esc(c.slug)}" data-mega="${esc(c.slug)}" aria-expanded="false" aria-controls="bbMega">${esc(c.name)}</button>`;
      }
      return `<a class="bb-nav__link${sale ? ' bb-nav__link--sale' : ''}" href="${url(c.slug)}" data-cat="${esc(c.slug)}" data-nav="${esc(c.slug)}">${esc(c.name)}${sale ? ' ✦' : ''}</a>`;
    }).join('');
    applyActive();
  }

  function applyActive() {
    $$('[data-cat]').forEach((el) => {
      const on = shell.active != null && el.dataset.cat === shell.active;
      el.classList.toggle('is-active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
  }
  shell.setActive = (slug) => { shell.active = slug || null; applyActive(); };

  // ── Mega menu (web) ─────────────────────────────────────────────────────
  let megaOpen = null, megaTimer = null, megaInTimer = null;

  shell.openMega = function (slug) {
    const cat = shell.tree.find((c) => c.slug === slug);
    if (!cat || !cat.subs || !cat.subs.length) return;
    clearTimeout(megaTimer);
    megaOpen = slug;
    $$('[data-mega]').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.mega === slug)));
    const img = $('#bbMegaImg');
    if (cat.image) { img.src = cat.image; img.alt = cat.name; img.hidden = false; } else { img.hidden = true; }
    $('#bbMegaCols').innerHTML = cat.subs.map((sub) => {
      const title = isSoon(sub)
        ? `<h3 class="bb-mega__title bb-mega__soon">${esc(sub.name)}<span class="bb-mega__badge">Coming soon</span></h3>`
        : `<h3 class="bb-mega__title"><a href="${url(cat.slug, sub.slug)}" data-nav="${esc(cat.slug)}/${esc(sub.slug)}">${esc(sub.name)}</a></h3>`;
      const links = secItems(sub).map((s) => isSoon(s)
        ? `<span class="bb-mega__link bb-mega__soon">${esc(s.name)}<span class="bb-mega__badge">Coming soon</span></span>`
        : `<a class="bb-mega__link" href="${url(cat.slug, sub.slug, s.slug)}" data-nav="${esc(cat.slug)}/${esc(sub.slug)}/${esc(s.slug)}">${esc(s.name)}</a>`).join('');
      return `<div>${title}${links}</div>`;
    }).join('') + `<div><a class="bb-mega__all" href="${url(cat.slug)}" data-nav="${esc(cat.slug)}">Shop all ${esc(cat.name)}</a></div>`;
    $('#bbMega').hidden = false;
  };

  shell.closeMega = function () {
    megaOpen = null;
    clearTimeout(megaInTimer);
    $$('[data-mega]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    const m = $('#bbMega');
    if (m) m.hidden = true;
  };
  const scheduleMegaClose = () => { clearTimeout(megaTimer); megaTimer = setTimeout(shell.closeMega, 250); };

  function wireMega() {
    const nav = $('#bbNav'), mega = $('#bbMega');
    nav.addEventListener('mouseover', (e) => {
      const b = e.target.closest('[data-mega]');
      if (b) { clearTimeout(megaTimer); clearTimeout(megaInTimer); megaInTimer = setTimeout(() => shell.openMega(b.dataset.mega), 150); }
      else if (e.target.closest('a')) { clearTimeout(megaInTimer); scheduleMegaClose(); }
    });
    nav.addEventListener('mouseleave', () => { clearTimeout(megaInTimer); scheduleMegaClose(); });
    mega.addEventListener('mouseenter', () => clearTimeout(megaTimer));
    mega.addEventListener('mouseleave', scheduleMegaClose);
    nav.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mega]');
      if (!b) return;
      if (megaOpen === b.dataset.mega) navigate(b.dataset.mega); else shell.openMega(b.dataset.mega);
    });
    nav.addEventListener('keydown', (e) => {
      const b = e.target.closest('[data-mega]');
      if (b && e.key === 'ArrowDown') { e.preventDefault(); shell.openMega(b.dataset.mega); const first = $('#bbMega a'); if (first) first.focus(); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && megaOpen) { const b = $(`[data-mega="${megaOpen}"]`); shell.closeMega(); if (b) b.focus(); } });
    document.addEventListener('click', (e) => { if (megaOpen && !e.target.closest('#bbNav') && !e.target.closest('#bbMega')) shell.closeMega(); });
    window.addEventListener('scroll', () => { if (megaOpen) shell.closeMega(); }, { passive: true });
  }

  // ── Drawer (phone and tablet) ───────────────────────────────────────────
  // Three levels like before: categories -> sub-categories -> secondary. One list, re-rendered per level.
  let drawerHandle = null;
  let drawerStack = []; // [{title, items}]

  const chevron = '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"><polyline points="9 6 15 12 9 18"/></svg>';

  function drawerRoot() {
    const items = [{ label: 'Shop all', href: '/shop', nav: 'shop-all' }];
    shell.tree.forEach((c) => {
      if (isSoon(c)) items.push({ label: c.name, soon: true });
      else if (c.subs && c.subs.length) items.push({ label: c.name, drill: () => drawerCategory(c) });
      else items.push({ label: c.name + (c.slug === 'sale' ? ' ✦' : ''), href: url(c.slug), nav: c.slug, sale: c.slug === 'sale' });
    });
    return items;
  }
  function drawerCategory(c) {
    const items = [{ label: 'Shop all ' + c.name, href: url(c.slug), nav: c.slug, all: true }];
    c.subs.forEach((sub) => {
      if (isSoon(sub)) items.push({ label: sub.name, soon: true });
      else if (secItems(sub).length) items.push({ label: sub.name, drill: () => drawerSub(c, sub) });
      else items.push({ label: sub.name, href: url(c.slug, sub.slug), nav: c.slug + '/' + sub.slug });
    });
    pushLevel(c.name, items);
  }
  function drawerSub(c, sub) {
    const items = [{ label: 'Shop all ' + sub.name, href: url(c.slug, sub.slug), nav: c.slug + '/' + sub.slug, all: true }];
    secItems(sub).forEach((s) => {
      if (isSoon(s)) items.push({ label: s.name, soon: true });
      else items.push({ label: s.name, href: url(c.slug, sub.slug, s.slug), nav: c.slug + '/' + sub.slug + '/' + s.slug });
    });
    pushLevel(sub.name, items);
  }
  function pushLevel(title, items) { drawerStack.push({ title, items }); renderDrawer(); }

  let drawerActions = [];
  function renderDrawer() {
    const level = drawerStack[drawerStack.length - 1];
    const items = level ? level.items : drawerRoot();
    drawerActions = items;
    $('#bbDrawerList').innerHTML = items.map((it, i) => {
      if (it.soon) return `<li><span class="bb-drawer__item bb-drawer__soon">${esc(it.label)}<span class="bb-mega__badge">Coming soon</span></span></li>`;
      const cls = 'bb-drawer__item' + (it.sale ? ' bb-drawer__item--sale' : '') + (it.all ? ' bb-drawer__item--all' : '');
      if (it.drill) return `<li><button class="${cls}" type="button" data-i="${i}">${esc(it.label)}${chevron}</button></li>`;
      return `<li><a class="${cls}" href="${it.href}" data-nav="${esc(it.nav)}">${esc(it.label)}</a></li>`;
    }).join('');
    const sub = !!level;
    $('#bbDrawerBack').hidden = !sub;
    $('#bbDrawerLogo').hidden = sub;
    const t = $('#bbDrawerTitle');
    t.hidden = !sub;
    t.textContent = level ? level.title : '';
    $('#bbDrawerList').scrollTop = 0;
  }

  shell.openDrawer = function () {
    if (drawerHandle) return;
    drawerStack = [];
    renderDrawer();
    const layer = $('#bbDrawerLayer');
    $('#menuToggle').setAttribute('aria-expanded', 'true');
    drawerHandle = BBDialog.open(layer, {
      dialog: $('#bbDrawer'),
      opener: $('#menuToggle'),
      onClose() { drawerHandle = null; $('#menuToggle').setAttribute('aria-expanded', 'false'); },
    });
  };
  shell.closeDrawer = function () { if (drawerHandle) drawerHandle.close(); };

  function wireDrawer() {
    $('#menuToggle').addEventListener('click', shell.openDrawer);
    $('#bbDrawerBack').addEventListener('click', () => { drawerStack.pop(); renderDrawer(); });
    $('#bbDrawerList').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (b) { const it = drawerActions[Number(b.dataset.i)]; if (it && it.drill) it.drill(); }
    });
  }

  // ── Search ──────────────────────────────────────────────────────────────
  const SUGGESTIONS = ['moisturiser', 'bag', 'retinol', 'earrings', 'cosrx'];
  let sugTimer = null, sugIdx = 0, searchOpen = false;

  function setPlaceholder() { $('#bbSearchInput').placeholder = 'Search ' + SUGGESTIONS[sugIdx]; }

  // iOS can pan the visual viewport when the keyboard opens; keep the sticky shell on screen.
  function syncViewport() {
    const host = $('#bbShell').parentElement;
    const vv = window.visualViewport;
    const off = vv ? Math.max(0, vv.offsetTop) : 0;
    if (host && host.id === 'stickyShell') host.style.transform = off ? `translateY(${off}px)` : '';
  }

  shell.openSearch = function () {
    if (searchOpen) return;
    searchOpen = true;
    shell.closeMega();
    document.body.classList.add('bb-searching');
    $('#bbSearchBar').hidden = false;
    $$('[aria-controls="bbSearchBar"]').forEach((b) => b.setAttribute('aria-expanded', 'true'));
    sugIdx = 0; setPlaceholder();
    sugTimer = setInterval(() => { sugIdx = (sugIdx + 1) % SUGGESTIONS.length; setPlaceholder(); }, 2500);
    if (window.visualViewport) { window.visualViewport.addEventListener('resize', syncViewport); window.visualViewport.addEventListener('scroll', syncViewport); }
    document.dispatchEvent(new CustomEvent('bbshell:layout'));
    $('#bbSearchInput').focus({ preventScroll: true }); // inside the click handler, so iOS raises the keyboard
  };
  shell.closeSearch = function () {
    if (!searchOpen) return;
    searchOpen = false;
    clearInterval(sugTimer);
    document.body.classList.remove('bb-searching');
    $('#bbSearchBar').hidden = true;
    $('#bbSearchInput').value = '';
    $$('[aria-controls="bbSearchBar"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (window.visualViewport) { window.visualViewport.removeEventListener('resize', syncViewport); window.visualViewport.removeEventListener('scroll', syncViewport); }
    const host = $('#bbShell').parentElement;
    if (host && host.id === 'stickyShell') host.style.transform = '';
    document.dispatchEvent(new CustomEvent('bbshell:layout'));
  };
  shell.search = function (q) {
    q = String(q || '').trim();
    if (!q) return;
    shell.closeSearch();
    if (typeof shell.onSearch === 'function' && shell.onSearch(q) === true) return;
    window.location.href = '/?q=' + encodeURIComponent(q);
  };

  function wireSearch() {
    $('#headerSearchBtn').addEventListener('click', () => (searchOpen ? shell.closeSearch() : shell.openSearch()));
    $$('[data-bb-search-open]').forEach((b) => b.addEventListener('click', shell.openSearch));
    $$('[data-bb-search-close]').forEach((b) => b.addEventListener('click', shell.closeSearch));
    $('#bbSearchBar').addEventListener('submit', (e) => { e.preventDefault(); shell.search($('#bbSearchInput').value); });
    $('#bbSearchBar').addEventListener('keydown', (e) => { if (e.key === 'Escape') { shell.closeSearch(); $('#headerSearchBtn').focus(); } });
  }

  // ── Bag count (web shows "BAG (n)"; pages keep updating #cartCount) ─────
  function wireBag() {
    const count = $('#cartCount'), text = $('#bbBagText');
    if (!count || !text) return;
    const sync = () => { const n = parseInt(count.textContent, 10) || 0; text.textContent = '(' + n + ')'; };
    sync();
    new MutationObserver(sync).observe(count, { childList: true, characterData: true, subtree: true });
  }

  // ── Free-delivery wording, from the one shared setting ──────────────────
  function wireDelivery() {
    if (!window.BBDelivery) return;
    const t = 'Free ' + (BBDelivery.DEFAULT_ZONE === 'nairobi' ? 'Nairobi ' : '') + 'delivery over KSh ' + BBDelivery.freeFrom().toLocaleString('en-KE');
    $$('[data-bb-free-delivery]').forEach((el) => { el.textContent = t; });
  }

  // ── Menu data ───────────────────────────────────────────────────────────
  function setTree(tree) {
    shell.tree = Array.isArray(tree) ? tree : [];
    renderRows();
    if (drawerHandle) renderDrawer();
  }
  shell.ready = new Promise((resolve) => { shell._resolve = resolve; });

  function init() {
    if (!$('#bbShell')) return;
    wireMega(); wireDrawer(); wireSearch(); wireBag(); wireDelivery();
    interceptLinks(document); // document-level, so links still work if a page moves the category row elsewhere (home does)
    try { const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null'); if (cached) setTree(cached); } catch (e) { /* ignore */ }
    fetch('/api/menu').then((r) => (r.ok ? r.json() : Promise.reject(new Error('menu ' + r.status)))).then((tree) => {
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(tree)); } catch (e) { /* ignore */ }
      setTree(tree);
    }).catch((e) => console.warn('[shell] menu not loaded, using the built-in links:', e.message)).finally(() => shell._resolve(shell.tree));
  }

  // Names the old per-page scripts exposed (inline handlers and page code still call these).
  window.openDrawer = shell.openDrawer;
  window.closeDrawer = shell.closeDrawer;
  window.toggleSearch = () => (searchOpen ? shell.closeSearch() : shell.openSearch());
  window.navigateShop = navigate;
  window.closeSearchUI = shell.closeSearch;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
