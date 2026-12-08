#!/usr/bin/env python3
"""Phase 7: remove inline-<style> rules whose classes/ids no longer exist anywhere the page can reach.

A comma-separated selector part is dead when it names a .class or #id that appears nowhere in the
page's markup/scripts, the shared scripts (public/js), the partials, or a style attribute. A rule
goes only when every part is dead. Element-only selectors, :root, @font-face, @keyframes are kept.
Dynamic names ("badge--" + type) count as used when their prefix is followed by a quote, ${ or +.

  python3 scripts/prune-unused-css.py            dry run, prints what would go
  python3 scripts/prune-unused-css.py --apply    rewrites the pages
"""
import re, sys, glob, os
ROOT = os.path.join(os.path.dirname(__file__), '..')
PAGES = ['index', 'collection', 'product', 'checkout', 'saved']
APPLY = '--apply' in sys.argv

def read(p):
    return open(os.path.join(ROOT, p), encoding='utf8').read()

shared = ''.join(read(p) for p in sorted(glob.glob('public/js/*.js', root_dir=ROOT) + glob.glob('partials/*.html', root_dir=ROOT)))

def split_items(css):
    """Split CSS text into top-level items: (text, prelude, body or None)."""
    items, i, n = [], 0, len(css)
    while i < n:
        m = re.compile(r'\s*').match(css, i); j = m.end()
        if j >= n: break
        if css.startswith('/*', j):
            e = css.find('*/', j); e = n if e < 0 else e + 2
            items.append((css[i:e], None, None)); i = e; continue
        k = j
        while k < n and css[k] not in '{;':
            k += 1
        if k >= n: items.append((css[i:], None, None)); break
        if css[k] == ';':
            items.append((css[i:k + 1], None, None)); i = k + 1; continue
        depth, e = 1, k + 1
        while e < n and depth:
            if css[e] == '{': depth += 1
            elif css[e] == '}': depth -= 1
            e += 1
        items.append((css[i:e], css[j:k].strip(), css[k + 1:e - 1])); i = e
    return items

def split_commas(sel):
    parts, d, cur = [], 0, ''
    for ch in sel:
        if ch in '([': d += 1
        if ch in ')]': d -= 1
        if ch == ',' and d == 0: parts.append(cur); cur = ''
        else: cur += ch
    parts.append(cur)
    return parts

def used(name, corpus):
    if name in corpus: return True
    stem = re.sub(r'[^-_]*$', '', name)
    return len(stem) >= 4 and re.search(re.escape(stem) + r'[\'"`$+]', corpus) is not None

def prune(css, corpus, removed):
    out = []
    for text, pre, body in split_items(css):
        if pre is None: out.append(text); continue
        if pre.startswith('@media') or pre.startswith('@supports'):
            inner = prune(body, corpus, removed)
            if inner.strip(): out.append(f"{text[:text.index('{') + 1]}{inner}}}")
            else: removed.append(pre)
            continue
        if pre.startswith('@'): out.append(text); continue
        live = False
        for part in split_commas(pre):
            toks = re.findall(r'[.#]([A-Za-z_][\w-]*)', re.sub(r'\[[^\]]*\]|\([^)]*\)|"[^"]*"', '', part))
            if all(used(t, corpus) for t in toks): live = True; break
        if live: out.append(text)
        else: removed.append(pre)
    return ''.join(out)

total = 0
for page in PAGES:
    path = f'public/{page}.html'
    html = read(path)
    styles = list(re.finditer(r'(<style[^>]*>)(.*?)(</style>)', html, re.S))
    outside = re.sub(r'<style[^>]*>.*?</style>', '', html, flags=re.S)
    corpus = outside + shared
    removed, new = [], html
    for m in reversed(styles):
        pruned = prune(m.group(2), corpus, removed)
        pruned = re.sub(r'\n\s*\n\s*\n+', '\n\n', pruned)
        new = new[:m.start(2)] + pruned + new[m.end(2):]
    print(f'{path}: {len(removed)} rules removable, {len(html) - len(new)} bytes')
    if '-v' in sys.argv:
        for r in removed: print('   ', r[:110])
    total += len(removed)
    if APPLY: open(os.path.join(ROOT, path), 'w', encoding='utf8').write(new)
print('total', total)
