#!/usr/bin/env python3
"""Phase 1 helper: removes the per-page menu code (search prompt, CATEGORY_TREE, mega nav, drawer, init calls).
Usage: strip-shell-js.py <page.html> <first-marker-after-shell-code>   e.g. '  function fmt(p)'"""
import sys
p, end_marker = sys.argv[1], sys.argv[2]
s = open(p).read()
i = s.index("  function toggleSearch() {")
j = s.index(end_marker, i)
removed = s[i:j]
assert "CATEGORY_TREE" in removed and "setDrawerLevel" in removed, 'unexpected block'
s = s[:i] + s[j:]
# init calls and menu refresh
k = s.index("  buildMegaNav();\n  buildDrawer();\n")
s = s[:k] + s[k + len("  buildMegaNav();\n  buildDrawer();\n"):]
a = s.index("  // Refresh the fallback category tree")
b = s.index("  })();", a) + len("  })();\n")
s = s[:a] + s[b:]
open(p, 'w').write(s)
print(p, 'removed', removed.count('\n'), 'lines of shell code')
