# Design files — Buy the Look V2 (product page)

From the "Beyond Beauty — Mobile Page Designs" canvas: https://claude.ai/artifact/6u4dwmJJvY6hQG1BAPDfBD (page "2 · Product", row "Product page · Buy the Look").

| Folder | What it is | Use it for |
| --- | --- | --- |
| `screens/` | PNG renders of the nine V2 artboards, plus `V2-mobile-flow-overview.png` (Janet's screenshot of the three mobile screens with real photos) | Visual target. Compare your build against these |
| `reference-html/` | The same nine artboards as plain HTML that opens in a browser | Inspect exact spacing, sizes, copy and class names with dev tools |
| `canvas-source/` | The original artboard source files (`.dc.html`) | Exact markup and inline styles if anything above is unclear |
| `styles/` | `tokens.css`, `tokens.json` and `bundle.css` — the Beyond Beauty design system | The classes and tokens the designs use. Port what the site lacks; don't invent new values |

Notes:

- Photos are grey placeholders in the PNGs and reference HTML (the real images live on the canvas). `V2-mobile-flow-overview.png` shows them with real photos.
- The renders use fallback fonts because Google Fonts could not load when they were made. The real fonts are **Jost** (sans) and **Cormorant Garamond** (serif, italic for "Buy the Look").
- In the full-page PNGs of the product page, the sticky buy bar appears mid-page; on a real phone it sits at the bottom of the screen.
- The `{{ }}` placeholders and `<sc-if>` tags in `canvas-source/` belong to the design tool; ignore them.

Artboards:

| Screen | Mobile 390 | Tablet 834 | Desktop 1440 |
| --- | --- | --- | --- |
| Product page on load | Look-Product-Closed | Look-Product-Tablet | Look-Product-Desktop |
| Buy the Look sheet / pop-up | Look-Sheet | Look-Sheet-Tablet | Look-Sheet-Desktop |
| Bag after adding | Look-Bag | Look-Bag-Tablet | Look-Bag-Desktop |
