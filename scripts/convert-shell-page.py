#!/usr/bin/env python3
"""One-off helper used for the Phase 1 shell rollout: swaps a page's own header, drawer and footer
for the shared partials and removes the duplicated menu code. Usage: convert-shell-page.py <page.html>
Each step asserts that it found what it expects, so a page that differs fails loudly instead of being half-converted."""
import re, sys
p = sys.argv[1]
s = open(p).read()

def sub1(pattern, repl, flags=re.S, what=''):
    global s
    new, n = re.subn(pattern, repl, s, count=1, flags=flags)
    assert n == 1, 'not found: ' + (what or pattern[:60])
    s = new

# 1. announcement bar -> partial
sub1(r'<div class="announce-bar">.*?</div>\n', '<!--include:announcement-->\n', what='announce-bar')
# 2. header, mega panel inside sticky shell -> partial (keep breadcrumb-bar and the shell wrapper)
sub1(r'<div class="sticky-shell"(?: id="stickyShell")?>\n\s*<header class="site-header".*?</header>\n', '<div class="sticky-shell" id="stickyShell">\n  <!--include:header-->\n', what='site-header')
# 3. drawer -> partial
sub1(r'<!-- Mobile drawer overlay -->.*?</aside>\n', '<!--include:drawer-->\n', what='drawer')
# 4. footer -> partial
sub1(r'<footer class="site-footer">.*?</footer>\n', '<!--include:footer-->\n', what='footer')
# 5. stylesheets, after the badges stylesheet
sub1(r'(<link rel="stylesheet" href="/css/badges\.css[^>]*>\n)', r'\1<link rel="stylesheet" href="/css/tokens.css">\n<link rel="stylesheet" href="/css/components.css">\n<link rel="stylesheet" href="/css/shell.css">\n', what='badges.css link')
open(p, 'w').write(s)
print('html converted:', p)
