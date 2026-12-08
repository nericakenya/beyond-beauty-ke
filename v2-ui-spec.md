# Beyond Beauty KE — V2 UI/UX Rollout: Product Spec

Drafted 7 December 2026, updated 7 December with your answers (section 8). Phase 0 is built on `feature/v2-foundations` (section 7); nothing else yet. Source: the canvas "Beyond Beauty — Mobile Page Designs" (V0 = live site, V1 = proposal), the design system files in that canvas (`tokens.css`, `bundle.css`), `design-audit.md`, the live code on `feature/buy-the-look`, and the Buy the Look spec/plan in `buy-the-look-claude-code/docs/`.

---

## 1. Scope

**In scope:** everything on canvas pages 1–3, plus the Tablet (834) and Desktop (1440) versions.

| Canvas page | Boards |
|---|---|
| 1 · Browse | Menu drawer, Shop grid, Category pages (gold sub-bar + style chips), Filter & sort, Quick add, Added-to-bag, Save + alerts, Saved items, Home V1, Tablet/Desktop equivalents |
| 2 · Product | Product V1 (gallery, accordion, delivery, you may also like), sticky buy bar, size-first and in-bag states, out-of-stock |
| 3 · Bag & checkout | Bag, WhatsApp checkout (4 states), order-sent screen |

**Out of scope (per your instruction or the canvas):**
- **Home → Buy the Look section.** The home V1 board has it; leave it out. The three "Look-Var" home boards are also out.
- **Product page → Buy the Look.** Already built on `feature/buy-the-look` (sheet, stone button, buy bar, V2 bag panel). This spec builds *around* it and does not redo it.
- **M-Pesa checkout** (Checkout, Mpesa, Confirmed boards). Marked "coming later" on the canvas.
- **Thriftly** (confirmed out of scope for now): no Thriftly pages, and the Thriftly banner and listings on the live home page stay exactly as they are. Policy pages only inherit the new header and footer.
- **Archive page** (old Buy the Look, old category, Delivery B/C).
- **Badges V2 (icons).** V1 text badges went live 5 Dec. V2 is a later, separate step.

---

## 2. Where the site is today

- **Plain HTML + Express, no build step.** `index.html` (home *and* shop grid, 3,086 lines), `collection.html`, `product.html`, `checkout.html`. Each carries its own `<style>` block and its own copy of the header, drawer, footer and bag.
- **Two product cards** (shop and collection) that differ. Hearts exist on the shop card only; Quick add exists on the shop card only and is **hidden on phones**.
- **Hearts don't persist.** They live in an in-memory `Set` and are lost on reload. There is no Saved items page.
- **No filter sheet.** The shop has a sort `<select>` only. The product feed (`/api/products`, ~1.2 MB) is loaded whole, so filtering can run in the browser.
- **Navigation:** a desktop mega-nav and a three-level mobile drawer, both fed by `/api/menu` (Category → Sub-Category → Secondary). This tree already matches the designs' gold sub-bar levels.
- **Announcement bar** says "Free Nairobi delivery over KSh 7,500". The designs say "over KSh 9,500" everywhere.
- **Checkout** is already WhatsApp-based (`wa.me` with a pre-filled message), with a location search and zone select. There is no "order sent" screen.
- **Design-system adoption is partial.** Badges V1 (`css/badges.css`) is live. Buy the Look added `css/look.css`, a copy of the system's tokens and components **scoped under `.bb`** so it can't disturb the live pages' own `:root` variables. The product page's bag is the V2 panel.

### What `feature/buy-the-look` already touches (avoid duplicate work and conflicts)
`product.html` (large rewrite of the buy area and bag), `index.html` / `collection.html` / `checkout.html` (about 5–11 lines each, for the shared delivery module), new `look.css`, `look.js`, `dialog.js`, `delivery.js`, `routes/looks.js`.

**Reusable from that branch:** `dialog.js` (focus trap, Esc, scroll lock — use it for every sheet), `delivery.js` (single source for fees and thresholds), the `bb-sheet`, `bb-panel`, `bb-buybar`, `bb-select` and `bb-delivery` classes.

---

## 3. Design system, and how we adopt it

The system provides `tokens.css` (colour, spacing, type, layout sizes) and `bundle.css` (about 46 KB of components: header, drawer, sheet, pill, button, product card, badge, accordion, footer, and more). Mobile is the default; `bb--web` switches to the web layout in the canvas.

**Adoption approach — page by page, not big bang:**
1. Ship `public/css/tokens.css` and `public/css/components.css` (generated from the canvas files; `look.css` becomes part of it).
2. A page opts in with `class="bb"` on `<body>` once it has been converted. Unconverted pages keep their old variables. This is the same mechanism Buy the Look already uses, so nothing breaks mid-rollout.
3. Replace the canvas's `.bb--web` modifier with real media queries: **base = phone, `min-width: 768px` = tablet, `min-width: 1024px` = desktop.** Canvas tablet boards are 834 wide and desktop 1440; these breakpoints cover them.
4. When the last page is converted, drop the old per-page `:root` blocks.

**Decisions the designs already make (treat as settled, update the code to match):**
- Palette: white, `#0e0e0e`, `#6b6560`, gold `#b5853a`; `gold-print #916a2e` for gold text under 24px.
- Type floor: 12px minimum, 10px badges only, **16px on every form field** (stops iPhone zoom on tap).
- Fonts: Jost 400/500/600 and Cormorant Garamond 400/500/400-italic only. Self-host them (the audit found five Cormorant styles loading from Google today and fake-bold from unloaded weights).
- Square corners, no shadows, 44px minimum tap targets.
- WhatsApp actions use the real WhatsApp icon in ink, outline style (the design retires the green button). This resolves audit decision 1.
- Tagline "For everyday rituals" replaces "NAIROBI · KENYA".

---

## 4. Conflicts between the designs and the live site

These need your call; the build can't guess them.

| # | Conflict | Recommendation |
|---|---|---|
| 1 | **Free-delivery threshold.** Designs: KSh 9,500 everywhere. Live: zone-based, Nairobi 7,500 / Greater Nairobi 10,500, in `delivery.js`. | **Decided: keep zone-based.** Announcement bar reads "Free Nairobi delivery over KSh 7,500"; every figure comes from `delivery.js`. The 9,500 in the canvas boards is wrong and is not built. |
| 2 | **Announcement bar.** Live bar also carries the WhatsApp number. Design is the delivery line only. | Follow the design. The number is in the footer, drawer and WhatsApp button. |
| 3 | **Desktop hero.** Option A or B. | **Decided: keep the hero as it is today; the A/B question stays open.** Home phase builds no new hero. |
| 4 | **Desktop filter.** Pop-up (Filter-Desktop) or sidebar column (option B). | Pop-up: one component for all three sizes. Sidebar later if wanted. |
| 5 | **Style chips.** See section 5.2 for what they are. | No Airtable change needed: the chips are the existing secondary sub-categories, which already include Mini Bags. |
| 6 | **Trust strip on Home.** Your own design differs from the system's Reassurance strip. | Build the canvas version (Order on WhatsApp · Pay with M-Pesa · Delivery across Kenya). "Pay with M-Pesa" is confirmed okay. |
| 7 | **Product page V1 vs the branch.** The V1 product board has no Buy the Look; the branch's product page already has the V2 bag, stone button and buy bar on every product. | Product V1 is built on top of the branch after it merges (see phasing). The "Product-All" board is the target look. |

---

## 5. Feature spec by area

Each item lists what changes, what exists, and what is genuinely new.

### 5.1 Shell (every page): announcement bar, header, category row, drawer, footer
- **Header (mobile):** menu icon left, logo centre, bag right, 56px. Row below: search icon + BEAUTY / ACCESSORIES / HOME / SALE ✦, sticky under the header. Matches live nav labels.
- **Drawer:** SHOP ALL, NEW IN, FASHION›, BEAUTY›, ACCESSORIES›, HOME›, THRIFTLY ✦, SALE ✦; Saved items; Delivery & refunds; ORDER ON WHATSAPP; tagline. Keep the three-level drill-down fed by `/api/menu`.
- **Desktop:** header with SEARCH / SAVED / BAG (n), nav row, mega menu per category (columns from the menu tree, plus a photo). Tablet gets the drawer with a sub-panel.
- **Footer:** one shared component (SHOP / HELP columns, WhatsApp button, © line).
- **Search (decided: keep the current implementation).** Live behaviour, now documented on the canvas (Browse page, new row "Home · Search · V0", five screenshots): an inline field replaces the category row on mobile or the nav row on desktop, the placeholder cycles through suggestions, and submitting shows results in the shop grid. The V2 header just hosts the same field. **One inconsistency to fix while here:** on the collection and product pages the search icon opens a plain browser `prompt()` instead of the inline field. Making the shared header use the home page's field everywhere is part of Phase 1, with no new design needed.
- **Build as shared partials** (see 6), not copy-paste into five files.

### 5.2 Browse: Shop and Category pages
- **One product card** for Shop, Category, Home rails, "You may also like", Saved. Photo (3:4) with up to 3 swipeable photos (scroll-snap with dots), heart top-right, quick-add "+" bottom-right, V1 badges top-left (already live), name (2-line clamp), price (gold for sale, struck old price). Handmade stamp bottom-left is already part of the V1 badge rules.
- **Collection band + toolbar:** page title, then `FILTER (n)` · `N products` · `SORT`. Toolbar sticks with the sub-bar.
- **Style chips, explained.** The row of small grey pills under the toolbar on category pages (TOTE 6, SHOULDER 3, MINI 5, CLUTCH 3, WALLETS 5; the selected one turns black with a tick). They narrow the grid to one *type* of product within the category, and the number is how many items you'd get, so a shopper never lands on an empty result. They are multi-select (Shoulder + Mini = 8 items) and are the same values as a "Style" section in the Filter sheet. They appear only where a category has natural types (Bags & Wallets; jewellery would have Earrings, Rings and so on). They are **not** the gold bar: the gold bar moves between sibling categories (Jewellery, Bags & Wallets, Body Accessories…), the chips filter inside the one you picked. Data: no new Airtable field. Products already carry a secondary sub-category (`sec_name`); in Bags & Wallets today that gives Shoulder Bags 43, Clutches 33, Backpacks 17, Bag Charms 13, Mini Bags 9, Crossbody 8, Tote Bags 6, Handbags 4, Makeup Bags 2. The chips are built from those, with counts computed in the browser. **Decided:** show only chips that have products in them, computed from the products in the current view, so an empty type (such as "Wallets" today) never appears and the counts follow the current selection. When there are many types the row scrolls sideways, and every type stays available under Style in the Filter sheet.
- **Category pages:** title only, then the **gold sub-bar** (siblings at this level, white text on gold, active = black chip, edge fade for scroll), then style chips with counts (multi-select, never a dead end), then the grid. "Clear selection · see all 22 bags" under the grid.
- **Grid:** 2 columns mobile, 3 tablet, 4 desktop. "Showing 16 of 307" + progress line + LOAD MORE. The existing mixed-order rule (similar products and out-of-stock items kept apart) stays.
- **Filter & sort sheet:** sort radios (Featured, Newest, Price ↑, Price ↓), category pills, price bands (Under 2,000 / 2,000–5,000 / Over 5,000), In stock only, On sale. Footer: CLEAR ALL (disabled until something is chosen) + "SHOW 307 RESULTS" (live count). Sheet on mobile and tablet, pop-up on desktop.
  *Build note:* all client-side on the loaded feed. The count and the style-chip counts are computed from it, with no new endpoint.
- **Quick add sheet:** product summary, colour pills (text, never photos), ADD TO BAG; confirms in place, then KEEP SHOPPING / VIEW BAG. Sizes appear when a product has them (follow the product page's size-first rule). **Fixes the audit's top phone problem** (no add-to-bag from the grid on a phone).
- **Added-to-bag sheet:** item just added, free-delivery progress, "Goes well with" (two small add-ons, one tap each), CHECKOUT / VIEW BAG / CONTINUE SHOPPING. *Decision to confirm:* the existing bag panel (V2, from the branch) already shows an "added" strip. Recommend that the quick-add confirmation *is* this sheet and the bag panel stays for "View bag", so there aren't two competing post-add screens.
- **Out of stock:** photo faded, quick-add hidden (V1 badge rule, already live).

### 5.3 Save (hearts) and Saved items — **largest new feature**
The designs show: first heart tap saves and offers optional alerts in a sheet (name / email / phone, all optional, "Turn on alerts" or "Not now, just save it"); later taps save instantly with a 4-second toast and Undo; a Saved items page with an "Alerts on" banner and per-item status (price dropped, only 1 left, in stock), ADD TO BAG, and ADD ALL TO BAG.

What exists: hearts that don't persist; a back-in-stock "Notify me" that stores phone numbers in the Restock Requests table and is sent by Joy through WhatsApp.

Decided: alerts use **both email and WhatsApp**, for **price drops** and **back in stock**. Recommended split so value ships early:
- **5.3a Save without alerts (frontend only):** persist saved items in `localStorage` (keyed product + colour, matching the existing card key), toast with Undo, header/drawer count, Saved items page. Price shown is always the current price from the feed; "price dropped" can be shown by remembering the price at save time.
- **5.3b Alerts (backend, confirmed wanted):** extend the Restock Requests table with Email, Alert type (Back in stock / Price drop) and Price when saved, and add a `POST /api/notifications/register` variant that accepts email or phone. Joy's 12-hourly job already checks stock and sends WhatsApp; add a price-drop check (current price below price when saved, notify once per drop) and send email through Resend, which the email-pipeline project already plans to use (React Email templates for the two alert types). Every email needs an unsubscribe link and every WhatsApp message a stop option, to match the "stop anytime" promise on the sheet. WhatsApp messages sent outside a customer's 24-hour window must be pre-approved Meta templates, so two new templates (back in stock, price drop) need submitting early because approval takes time. Opt-in is per person, not per item: the sheet says alerts stay on for everything saved from then on.
- Saved items for someone without alerts lives only on that device. Say so in the empty state.

### 5.4 Product page (V1)
Built on top of Buy the Look. Changes relative to the branch:
- **Gallery:** edge-to-edge swipe with a swipe bar and thumbnails below; badges per the V1 rules. Out-of-stock colours keep a faded, struck-through thumbnail (live rule).
- **Breadcrumbs** start at SHOP with chevrons.
- **Buy block, all on the first screen:** product type label, name, price (sale = gold + struck old), colour pills, ADD TO BAG, ORDER ON WHATSAPP, the Buy the Look button (branch), "Delivery from KSh 350 · free over …" and the progress line.
- **Sticky buy bar:** already on every product (branch). Align its look with the canvas.
- **States to cover:** size-first ("Choose a size" error on Add), already in bag ("1 already in your bag · Size 7 / View bag / Add another"), chosen colour out of stock (red "Out of stock", Notify me block replaces buy buttons, as today), on-model photo + video tag, star rating (**placeholder in the design; reviews don't exist, so build nothing for it**).
- **Accordion** loads fully closed: Product Details (description, material, dimensions), Care & Maintenance, Delivery & Returns. Beauty keeps its extra sections (How to Use, Ingredients, Concerns & Benefits). The Delivery section follows **Option A** (browse strip + rates table, zone details), but its figures come from `delivery.js`, so it will say 7,500 / 10,500, not the board's single 9,500.
- **You may also like → "Similar styles"** rail using the shared card.
- **Placeholders in the boards** ([MATERIALS], [DIMENSIONS], [CARE & MAINTENANCE]) are real Airtable fields (`Materials`, `Dimensions`, `Care Instructions`); no new data needed. The handbag-listing memory says dimensions are still missing on many handbags, so the section must hide itself when empty.

### 5.5 Bag and WhatsApp checkout
- **Bag:** header "Your bag (n)", free-delivery progress, lines (image, name, colour, sale price with struck original, stepper, Remove), subtotal, "Delivery · worked out at checkout", CHECKOUT, ORDER ON WHATSAPP. The V2 panel from the branch already covers this on the product page; extend the same component to shop, collection and checkout, which still have the old panel.
- **Checkout (WhatsApp):** logo + back only; collapsible order summary bar ("CHECKOUT · 2 ITEMS · KSh 4,399") on top; Step 1 of 2 (name, WhatsApp number, optional email), Step 2 of 2 (location search → zone rate and "Pay on delivery" or "Pay before dispatch" for outside Nairobi, address details); sticky "OPEN WHATSAPP & SEND ORDER" bar. Four boards = four states: empty/inactive, filled (Nairobi), summary open, outside Nairobi. Existing logic (location search, zone fees, message builder) is kept; this is a restyle plus the disabled-until-valid send button.
- **Order sent screen (new):** "Thank you", order reference, delivering to, items/total, payment method, "what next", CONTINUE SHOPPING, OPEN WHATSAPP AGAIN. Shown after the `wa.me` window is opened.
- **Order number (your question: can the site generate it, and Joy send it back?).** Yes for a reference, with a catch for the Airtable Order Number. The site already generates a reference when the order is sent (`Ref: BB-Wxxxxx` in the WhatsApp message), and Joy already saves it as `Web Ref` and detects duplicates by it. So: show that reference on the sent screen, and have Joy's confirmation message quote it back. The catch: the Airtable `Order Number` is a date-ordered sequence that is renumbered when an order is backdated, so a number promised at checkout could later change, and the site can't know the next number anyway. **Decided:** customers see the Web Ref (stable, instant) as their order number, and the Airtable Order Number rule is unchanged. Joy's confirmation says "Order BB-W4K2X9 (#123)" once she has created the order, so the Order Number is quoted only after it exists. The placement-time counter alternative is rejected.
- Fields at 16px (fixes the audit's iPhone zoom issue).

### 5.6 Home V1 (without Buy the Look)
Announcement bar, header, hero (photo with headline and SHOP button, three category photos on desktop option A), category row, **Bestsellers** carousel ("Customer favourites" / "Our Bestsellers", next card peeks, VIEW ALL), **Join the List**, **Shop by category** (Fashion, Beauty, Accessories, Home), reassurance strip, footer. The live home already has these as Airtable-driven sections (`/api/homepage/sections`, hero slider table), so this is a re-skin onto the shared card and sections, not new data. The hero stays as it is today (decision 2). The Thriftly banner and listings stay untouched (Thriftly is out of scope); they remain where they are on the live home page, below the new sections.

### 5.7 Tablet and Desktop
Not separate builds. Each component is written mobile-first and widens at 768 / 1024. The canvas tablet/desktop boards are the visual targets for: 3-up / 4-up grids, mega menu, filter pop-up, quick-add and added-to-bag as centred panels, two-column product page, two-column checkout with summary alongside.

---

## 6. Technical approach

1. **Shared shell without a build step:** server-side partials. `server.js` already rewrites `product.html` per request, so add a small include step (`<!--include:header-->`) fed from `public/partials/*.html`, cached. This avoids a flash of missing header and keeps SEO and WhatsApp link previews intact. Fallback if you'd rather not touch the server: a `shell.js` that injects them client-side (simpler, but flashes).
2. **One card template** in `public/js/card.js`, used by Shop, Category, Home rails, Similar styles and Saved. Replaces the two script-string templates in `index.html` / `collection.html`.
3. **State modules in `public/js/`:** `bag.js` (existing `bb_cart` logic pulled out of three pages), `saved.js` (new), `filters.js` (new). `dialog.js` for every sheet.
4. **Collection vs shop page:** `index.html` serves both home and shop. Keep the routes, but split the shop grid logic out of the home page's script so Home and Browse can be converted independently.
5. **Tracking:** keep `bbTrack` events and the `bb_cart` format unchanged. Add events for filter use, quick add, save/unsave, sort.
6. **Performance (audit items that ride along):** compress the 2 MB hero, add width/height to card images, lazy-load below the fold, serve static files with cache headers, and consider a slim `?cards=1` feed for the grid (it already exists; check that it is what the grid loads).
7. **Testing:** a Playwright check per converted page at 390 / 834 / 1440 against the canvas boards (as done for Buy the Look), plus `scripts/check-shop-spacing.js` kept passing for colour-split cards.

---

## 7. Phasing

Product and collection pages are the landing pages for social ads, so they come before Home. Each phase ships on its own.

| Phase | What | Depends on | Visible change |
|---|---|---|---|
| **0 · Foundations** (built, uncommitted) | Generated `tokens.css` + `components.css`, self-hosted fonts, server-side include mechanism, 16px checkout fields. Header/drawer/footer extraction moved to Phase 1 (they are restyled at the same time). Type floor and WhatsApp icon style move to each page's conversion. | none | Almost none (checkout fields 13px → 16px) |
| **1 · Shell** (built, committed) | Restyled announcement bar, header, category row, nav row + mega menu, drawer, search, footer on home, shop, collection, product, checkout and the three policy pages | 0 | Yes, site-wide |
| **2 · Browse** (built, committed) | One card, shop + category pages, gold sub-bar, style chips, toolbar, load-more, filter & sort sheet, quick add, added-to-bag | 1 | Yes |
| **3 · Product** (built, committed) | Product V1 on top of the merged Buy the Look | **BTL merged**, 1 | Yes |
| **4 · Bag & checkout** (built, committed) | Shared bag panel on every page, checkout restyle, order-sent screen | 3 | Yes |
| **5 · Save** (built, committed; sending not switched on) | Hearts, Saved sheet and toast, Saved items page, alerts opt-in and the alert pipeline | 2 | Yes |
| **6 · Home V1** | Re-skin onto shared card and sections; trust strip | 1–2 | Yes |
| **7 · Polish** | Remove old `:root` variable blocks, run the design-audit script, retire `look.css` duplicates | all | None |

**Branching:** Phases 0–2 don't touch the Buy the Look code (only five-line edits in `index.html`/`collection.html`), so they can start from `main` in parallel. Phase 3 should wait for Buy the Look to merge. Recommend rebasing the new work on `feature/buy-the-look` before Phase 1 so the shared delivery module and `.bb` classes are the base, rather than merging two divergent copies later. **Recommendation (your question 8):** start Phase 0 now on a new branch `feature/v2-foundations` cut from `feature/buy-the-look`, not from `main`. Reason: Buy the Look's `look.css`, `dialog.js` and `delivery.js` are the first slice of the same system, so building on them avoids two copies of the tokens and a merge fight later. Ask Janet to settle the test-look photos so Buy the Look can merge to `main` before Phase 3; Phases 0–2 don't depend on it. If you'd rather keep Buy the Look isolated, the fallback is a branch from `main` that ports `look.css` into the new `components.css` by hand. Nothing is pushed or deployed without your OK; deploy is live on push to `main`.

---

## 8. Decisions and open questions

**Decided (7 Dec):**
1. Free delivery stays zone-based (Nairobi 7,500, Greater Nairobi 10,500, rest of Kenya never free).
2. Hero stays as it is.
3. Search stays as the live site has it; the live screens are on the canvas.
4. Alerts: email and WhatsApp, for price drops and back in stock.
5. Style chips come from existing secondary sub-categories (no Airtable change), and only chips with products are shown.
6. Customers see the web reference (BB-W…) as their order number; Order Number bookkeeping is unchanged.
7. Thriftly is out of scope.
8. Phase 0 starts now on `feature/v2-foundations`, cut from `feature/buy-the-look`.
9. "Pay with M-Pesa" stays in the trust strip.

**Still open:**
- Desktop hero A vs B (parked).
- Alerts: approval of the two WhatsApp message templates with Meta, and the email sender address and unsubscribe wording.

---

## 9. Phase 0 status (7 Dec, branch `feature/v2-foundations`, not committed)

| Piece | Where | Notes |
|---|---|---|
| Design-system snapshot | `design-system/source/tokens.css`, `bundle.css` | Copies of the canvas files. Refresh from the canvas, then re-run the build. |
| Generator | `scripts/build-v2-css.js` (`--check` for CI) | Turns `.bb--web` / `.bb--tablet` into real media queries at 1024px and 768–1023px. Drops the dark theme. Scopes the type classes under `.bb`. |
| Stylesheets | `public/css/tokens.css`, `components.css` | Generated. Nothing links to them yet, so no live page changes. |
| Fonts | `public/fonts/*.woff2`, `public/css/fonts.css` | Jost 400–600, Cormorant Garamond 400–500 + 400 italic, latin subset, about 88 KB total. |
| Includes | `lib/includes.js`, `partials/`, wired in `server.js` | `<!--include:name-->` is replaced by `partials/name.html`. Pages without a marker are served exactly as before (tested: `scripts/test-includes.js`). The `/product` route reads its HTML itself and will call `includes.expand()` in Phase 1. |
| Kit page | `scripts/v2-kit/` | The category board rendered from the real CSS at 390 / 834 / 1440. Header measured 56px, 56px, 72px; fonts load; no failed requests. Not under `public/`, so it never deploys. |
| Checkout fields | `public/checkout.html` | `.form-input` and `.form-select` 13px to 16px (stops the iPhone zoom on tap). The only live change. |

Left for later phases on purpose: `look.css` still overrides the overlay rules for the live fixed layer, so it is not yet merged into `components.css` (done in Phase 2 when the sheets are converted; until then do not load both on one page); the type floor (12px) and WhatsApp outline style land with each page's conversion.

---

## 10. Phase 1 status (7 Dec, branch `feature/v2-foundations`)

**Built:** `partials/{announcement,header,drawer,footer}.html`, `public/js/shell.js`, `public/css/shell.css`. The four copies of the menu code (about 270 lines each) are gone from index, collection, product and checkout; one `BBShell` handles the category row, nav row, mega menu, three-level drawer, search and the bag count. Home keeps in-page navigation through two hooks (`BBShell.onNavigate`, `BBShell.onSearch`). `scripts/test-shell.js` runs 21 behaviour checks (all pass) and the Buy the Look checks (`scripts/test-looks.js`) still pass; the bag panel opens normally with `components.css` and `look.css` on one page.

**Fixed on the way:** `/?q=term` did nothing on the home page (the collection page's search sent people there); it now runs the search. Search on collection and product pages no longer uses the browser `prompt()` box. The footer's dead links (How to Order, Size Guide, TikTok, `#`) are gone.

**Decisions I made that you may want to change:**
- **Saved** (header, drawer) is left out until Phase 5; there is no Saved page to link to.
- **New In** and **Fashion** are not in the menu or footer: neither exists as a category in the Airtable menu table. Add them there and they appear.
- The announcement bar and footer show "Free Nairobi delivery over KSh 7,500", read from `delivery.js`.
- On Home (phone and tablet) the category row sits at the bottom of the first screen under the hero and sticks under the header once you scroll to it, as on the live site today (your call, 7 Dec). On every other page it is in the header.
- The WhatsApp floating button is untouched (still green; styled with the pages it sits on).
- Thriftly pages and the Thriftly section on Home are untouched.

**Left for cleanup (Phase 7):** each page still carries its old header, drawer and footer CSS, now unused; `fonts.css` is not linked yet because the pages' own content still uses the Google-hosted Jost weights (300, 700) that the self-hosted files don't have.

---

## 11. Phase 2 status (7 Dec, branch `feature/v2-foundations`)

**Built:** `public/js/card.js` (the one card), `public/js/sheets.js` (filter & sort, quick add, added-to-bag), `public/css/browse.css`. The card is used by the shop and category grid, the two home rails, collection pages and Similar styles on the product page. `scripts/test-browse.js` runs 33 checks (all pass); the shell checks and the Buy the Look checks still pass.

**What changed for shoppers**
- **Card:** up to three photos you swipe (dots underneath), V1 badges, heart, a "+" quick add, name over two lines, gold sale price with the old price struck. The hover-only "Order via WhatsApp" panel is gone from cards (the product page keeps it).
- **Category pages:** title band, then the gold sub-bar (All + the sub-categories, current one black), then FILTER (n) · N products · SORT, then style chips (only types that have products, counts follow the other filters, several can be chosen), then the grid, then "Showing X of N" with a progress line and LOAD MORE. A selected chip puts the type in the URL (`/shop/accessories/bags-wallets/clutches`); two or more go back to the sub-category URL. Direct links to a type still work. The old category banner photo is gone (the design has the title only).
- **Filter & sort sheet:** sort (Featured, Newest, Price low/high), category (only on pages with several), style, price bands, in stock only, on sale. The button shows the live count ("Show 18 results"); CLEAR ALL is disabled until something is chosen. Phone and tablet: sheet; web: centred pop-up. SORT opens the same sheet at the sort options. Everything runs in the browser over the products already loaded.
- **Quick add:** colour pills (the style's other colours), size or length pills when the colour has them (loaded when the sheet opens), ADD TO BAG, then the sheet turns into "Added to Your Bag": item, free-delivery progress, up to two small add-ons ("Goes well with": same category, KSh 1,800 or less, in stock), CHECKOUT, VIEW BAG, CONTINUE SHOPPING.
- **Page sizes:** shop and category pages show 16 then 16 more (was 48); home keeps 8 then 12.
- **Grid:** 2 across on phones, 3 on tablets, 4 on web.

**Decisions I made that you may want to change**
- **Add-ons rule** ("Goes well with") is my own: cheap items from the same category. Say if you want hand-picked pairs from Airtable instead.
- **Hearts** still last for the visit only (Phase 5).
- **Price sort** keeps the existing rule that moves colours of the same style apart, so cheap items with many colours interleave rather than sort strictly.
- **Collection and product pages** get the quick add sheet but not the add-ons (no product list there).
- The shop pages' bag is still the old side panel until Phase 4; "View bag" opens it.

**Left for later:** the old `.product-card`, `.filter-bar` and pill-bar CSS in `index.html`/`collection.html` is unused and still there (Phase 7 cleanup). `look.css` was not needed on the browse pages: the overlay and sheet rules are in `shell.css` and `components.css`.

---

## 12. Phase 3 status (7 Dec, branch `feature/v2-foundations`)

**Buy the Look** was merged into the local `main` (a straight fast-forward, no conflicts) before this phase. Not pushed, so nothing is live.

**Built:** the product page now follows the V1 design on phone, tablet and web (`public/product.html`, new `public/css/product.css`, small changes to `look.js` and `shell.css`). `scripts/test-product.js` runs 24 checks (all pass); shell, browse and Buy the Look checks still pass.

- **Gallery:** edge-to-edge swipe (scroll-snap), "1 / 4" count, progress bar and thumbnails that follow the photo, heart and share top-right (share uses the phone's share sheet, else copies the link), V1 badges. Tablet shows two photos across. Web: thumbnails in a column on the left, arrows, details sticky on the right.
- **Header:** the category row is not shown on product pages (the design has none); breadcrumbs sit on stone under the header: Shop › Category › Sub-category.
- **Summary:** label, name, price (gold with the old price struck), colour/size/length as **text pills** (sold-out options struck through but selectable), "Only X left", ADD TO BAG, ORDER ON WHATSAPP (outline, no green), the Buy the Look button and sticky buy bar from the branch, then the delivery card (stone, progress bar, "Spend KSh X more for free delivery within Nairobi", read from `delivery.js`).
- **Size first:** a size or length is never pre-selected when there is a choice. Add to bag without one scrolls to the options and says "Choose a size to add this to your bag"; the buy bar says "Size: choose one".
- **In the bag:** "1 already in your bag · Size 7 · View bag" above the buttons, and the button reads "Add another to bag".
- **Accordion** (native, closed on load): Product Details (tags, description, Material and Dimensions rows), Care & Maintenance, Delivery & Returns (the three zones with fees and free-over amounts from `delivery.js`, processing times, policy link). Beauty keeps How to Use, Ingredients, Concerns & Benefits. Empty sections hide.
- **Similar styles:** a rail with the shared card (peeks on phones, 4 across on web) under an eyebrow and italic heading.
- **Sold out:** unchanged logic, restyled: red "Out of stock", Notify me in place of the buy buttons.

**Fixed along the way**
- Adding to the bag before the options had finished loading could add the wrong line; it now waits for them.
- Before a size is chosen the page no longer looks sold out just because the first size is.

**Decisions I made that you may want to change**
- The text "Only 2 left" still shows under the options as well as the badge on the photo (as before). The design shows the badge only; say if you want the text removed.
- Hearts on the product page last for the visit only (Phase 5).
- Sale price on a size-first product shows the price of an in-stock size until you choose one.

**Not built (not in this repo's data):** star ratings and the video tag from the Variation 3 board (no reviews or video exist).

---

## 13. Phase 4 status (7 Dec, branch `feature/v2-foundations`)

**Built:** `public/js/bag.js` + `partials/bag.html` + `public/css/bag.css` (the bag panel, moved out of `look.css`), a rewritten `public/checkout.html` with `public/css/checkout.css`, and the order-sent screen. `scripts/test-checkout.js` runs 25 checks (all pass); shell, browse, product and Buy the Look checks still pass.

**Bag (every page):** home, shop, collection and product now open the same panel (full screen on phones, side panel from 768px): "YOUR BAG (n)", free-delivery progress from `delivery.js`, lines with stepper and Remove, subtotal, "Delivery · worked out at checkout", CHECKOUT · KSH, and **ORDER ON WHATSAPP** (a direct message with every line, quantity, price and the subtotal, no form). The old side panel is gone from the shop and collection pages. Buy the Look's "n items added" strip still works.

**Checkout:** logo and a way back only (announcement bar kept, no menu, footer or floating WhatsApp button, as drawn). A summary bar ("CHECKOUT · 2 ITEMS · KSh 4,399") opens to show the items; on web the summary sits beside the form, always open and sticky. Step 1 of 2 (name, WhatsApp number, optional email), Step 2 of 2 (delivery location, address details). Google Places search is kept: the picked place shows as a card with its rate ("Nairobi rate · KSh 350") and the payment rule ("Pay on delivery", or "Pay in full before we dispatch your order" outside Nairobi), with Change. If Google can't load, the delivery-area list is used, with the same rate and payment line. The send button is a **dark green** WhatsApp button (as drawn) and stays **inactive until the name, number, location and address are filled**, with a line saying what is missing. Sold-out lines still block sending, with the Remove button.

**Order sent:** after the WhatsApp window opens, the page shows "Thank you" with the ribbon photo, **ORDER SENT VIA WHATSAPP · BB-W…** (the same reference that is in the message, which Joy saves as the Web Ref), delivering to, items and total, payment rule, what happens next, CONTINUE SHOPPING and OPEN WHATSAPP AGAIN (same message). No Airtable Order Number is shown (your decision).

**Decisions I made that you may want to change**
- **The bag is not emptied when the order is sent** (as before), so "Open WhatsApp again" can rebuild the message and nothing is lost if WhatsApp did not send. Say if you want it cleared on send.
- The design's ribbon photo was copied into `public/images/order-sent.jpg`.
- The phone number is required but not format-checked (as before).
- Your 9,500 free-delivery figure appears nowhere; all amounts come from `delivery.js` (Nairobi 7,500, Greater Nairobi 10,500).

**Left for Phase 7:** each page's old, unused cart-panel and checkout CSS; the Thriftly pages still use their own header and checkout.

---

## 14. Phase 5 status (7 Dec, branch `feature/v2-foundations`)

**Built and tested here:**
- **Hearts:** saved on the device (`public/js/saved.js`), on the shop, category, home, collection and Similar styles cards and on the product page (colour-aware). The first ever heart tap saves and opens the **Saved** sheet (optional alerts; name, email, WhatsApp number; "Turn on alerts" or "Not now, just save it"); later taps save instantly with a toast ("Saved · alerts on", Undo, View). Tapping a saved heart removes it.
- **Saved items page** (`/saved`): alerts banner (off: invites you to turn them on; on: "We're watching these for you", sent by email and/or WhatsApp, Edit), each item with live price and stock (price dropped · X% off, only X left, in stock, out of stock with Notify me), ADD TO BAG (opens Quick add for sizes/colours), Remove, ADD ALL TO BAG · KSh (items that need a size or colour are left for you to choose), Continue shopping. SAVED (n) in the web header and in the drawer.
- **Alert details:** Edit changes the email or number, or turns alerts off. Everything saved while alerts are on is kept in step with the server.
- **Server (`routes/alerts.js`, `lib/alerts.js`, two new MySQL tables `alert_subscribers` and `alert_items` created on start):** subscribe, sync, unsubscribe (also the link at the bottom of every email), and an admin-key endpoint that works out what is due. Rules: **price drop** (below the price when saved, and below any price already announced), **low stock** (the same "Only X left" rule as the badge, told once, resets when stock recovers), **back in stock** (sold out at the last look, available now). `scripts/test-alerts.js` (22 checks) and `scripts/test-saved.js` (27 checks) pass, as do the shell, browse, product, checkout and Buy the Look checks.
- **Joy (`whatsapp-agent/src/saved-alerts.js`, `email.js`, `config.js`):** asks the shop what is due, sends one email per person (Resend) and a WhatsApp message (free text inside the 24-hour window, the approved template outside it), then tells the shop what was sent. It is **off** until `SAVED_ALERTS_CHECK_MINUTES` is set.

**Not tested, and what it needs before alerts can reach anyone**
1. **Real sending** was not exercised (no Resend key, no approved template here). The pieces are written to the same pattern as the existing back-in-stock alerts.
2. **Joy's settings (Railway):** `SHOP_ADMIN_KEY` (the shop's `ADMIN_KEY`), `SAVED_ALERTS_CHECK_MINUTES` (for example 720), `RESEND_API_KEY` and `EMAIL_FROM` (the same ones back-in-stock email already needs, domain verified in Resend).
3. **Meta template** for people outside the 24-hour window: name it in `SAVED_ALERT_TEMPLATE_NAME`. Suggested utility template: "Hi {{1}}, an update on something you saved at Beyond Beauty: {{2}}. See it here: {{3}}". Until it is approved, WhatsApp alerts reach only people who messaged in the last 24 hours; email works without it.
4. **Opting out on WhatsApp:** the message says "tell me here" but Joy does not yet turn alerts off from a chat message; today that is a manual step (the shop has the endpoint). Email has the one-tap unsubscribe link.
5. **Deploying the shop creates the two tables** in the production MySQL database (same way the orders tables were created).

**Decisions I made that you may want to change**
- Saved items and alert details stay on the device and on this server; there is no account. Someone who clears their browser loses the list (alerts keep working from the server's copy until they unsubscribe).
- Alerts watch the colour/product that was saved, using the shop's own price and stock; sale prices count as price drops only against the price at the moment of saving.
- The phone number is checked for a Kenyan format (07… / 01… / 254…); the email only for shape.

## 15. Colour gallery on the product page (8 Dec, approved; built before Phase 6)

Approved on the canvas boards `Gallery-M1…M8`, `Gallery-T1`, `Gallery-D1`, `Gallery-Rules`, `Gallery-Rules-B`.
Applies to products with two or more colours. Single-colour products are unchanged.

### 15.1 Behaviour
1. **Arrival.** A shop card link carries `&colour=`. The page opens on that colour, with its first photo as the hero. With no `?colour=`, it opens on the first colour in gallery order that is in stock.
2. **One gallery for all colours.** Every photo of every colour is in one strip, in batches: colour by colour in the colour order (15.2), then ONE group photo last.
3. **Choosing a colour** (swatch/option) scrolls to that colour's first photo. The other colours' photos stay in the strip.
4. **Swiping, tapping a thumbnail, arrow buttons or arrow keys into another colour** selects that colour. Option, title, price, stock cue, badges and the buy bar follow.
5. **Group photo.** Selected colour stays as it was (the last colour). Counter reads `ALL · 1 of 1`.
6. **Sold-out colour** is selectable (struck-through thumbnails, Notify me).
7. **A colour with no photos of its own** goes to the group photo with the note "No photos of X yet. Showing the photo of all colours." The note clears on the next photo change.
8. **Order stays fixed** while browsing: choosing a colour never reorders the strip.
9. **Bag, buy bar, share and heart** use the selected colour's first photo.

### 15.2 Colour order
- **A (base)** the order of the colour options (alphabetical today, from the data).
- **B** a colour whose photo has a model goes first. Detected from the photo's file name containing the word "model" (e.g. `…_model_01.jpg`); there is no other model marker in the data.
- **C** when sales exist, the best seller goes first. C overrides B.

### 15.3 Group photo rule
A group photo is any photo with no colour in its "Colour Names" entry, or with the word "group" in its file name. If there are several, the first is kept and the rest are dropped from this gallery.

### 15.4 Rule C data check (done)
Sales per colour come from Airtable **Order Items** (`tblpswAq35mO9IC4L`): Variant → colour, net units = `Quantity − Returned qty`. Items whose order is Cancelled or Returned are skipped (Orders `tbl12vYylCAoPJMnX`, `Status`). The server reads both tables read-only with the existing token, caches the result for 30 minutes, and falls back to rules A/B if the lookup fails. **No Airtable schema change.**

### 15.5 Display
- Counter bottom-right, 12px from the edges: `COLOUR · n of N` in caps (e.g. `COCOA · 1 of 5`), `ALL · 1 of 1` on the group photo. Quality tag bottom-left 12px; availability badges top-left.
- Thumbnails: no colour labels, no dividers, 8px gap everywhere. Scrolled to the end, the last thumbnail is 16px from the right edge (24px on tablet, matching the left padding).
- Progress bar: one segment per colour (width proportional to its photo count) plus one for the group photo; the fill shows the place within the current colour.
- Tablet: two photos across. Desktop: vertical thumbnail column as tall as the hero, with a fade at the bottom.
- First photo of each colour is preloaded. Arrow keys move between photos. Photo alt text reads "Black, photo 2 of 4" ("All colours, photo 1 of 1" for the group photo).

### 15.6 Build
- `lib/gallery.js` (ordering, group photo, missing colours; unit-tested), `routes/products.js` (`gallery` in `GET /api/products/:id`, sales lookup), `public/product.html` + `public/css/product.css`, `public/js/look.js` (buy bar photo follows the colour).
- API: `gallery = { items:[{thumb,full,colour|null,group}], colours:[{colour,count,first}], missing:[…], order:[…] }`. `images` and `colours` stay for older callers.
- Tests: `scripts/test-gallery.js`.

## 16. Phase 6 status: Home V1 (8 Dec, branch `feature/v2-foundations`)

**Home runs (your order, 8 Dec):** hero (unchanged) → category row → Bestsellers → Join the List → **Shop by category** → order / pay / delivery strip → **Bag these beauties · Before Its Too Late** → Thriftly (untouched) → shop grid. Buy the Look is left out. The Airtable collections rail ("Everyone's Talking About") is no longer shown on Home; its data and code are untouched.

- **Shop by category:** four tiles, Beauty, Jewellery, Bags, Sale, each with a model photo for now (looked up live from one product each: COSRX Hydrium cream, Faux Pearl Studs, XL Heritage City Bag, Faux Pearl Hoop Earrings; the list is `CATEGORY_TILES` in `public/index.html`). Links: `/shop/beauty`, `/shop/accessories/jewellery`, `/shop/accessories/bags-wallets`, `/shop/sale`. 2 across on phones, 4 across on tablet and web.
- **Strip:** black, three across (Order on WhatsApp · Pay with M-Pesa · Delivery across Kenya), icon beside the words on web.
- **Rail dots** (`public/js/carousel.js`): one dot per place the rail can rest; a swipe moves one card and one dot; the last dot lights at the end; tapping a dot goes there. A swipe on a rail card's photo moves the rail.
- **Tablet (768-1023px):** sections held to 834px with 24px sides, rails show 2.5 cards, 80px between sections.
- **Web (1024px and up):** 1360px wide with 40px sides, rails show 4 cards with previous / next arrows (no dots).
- Tests: `scripts/test-home-rails.js` (phone, tablet, web).

**Still open:** the real category photos (the model photos are placeholders), hero A/B on desktop (hero unchanged), and a visual check of the tablet and desktop Home on real devices.

## 17. Phase 7 status: cleanup (8 Dec, branch `feature/v2-foundations`)

- **Dead CSS removed from the pages:** 535 rules that no longer match anything (old header, drawer, footer, cart panel, filter bar, page hero, old product card, mega-menu and search styles in `index.html`, `collection.html`, `product.html`): about 52 KB less CSS across the three pages. Done with `scripts/prune-unused-css.py` (dry run by default, `--apply` to rewrite; a rule goes only when every class or id it names appears nowhere in the page, the shared scripts or the partials). Thriftly styles are untouched.
- **Checked:** full-page screenshots of home, shop, a category page, two product pages, checkout and saved at phone and desktop widths are pixel-identical before and after (the one phone home difference was the hero still loading on a cold start); all test suites pass.
- **Not done, on purpose:** `fonts.css` is still not linked (the pages use Jost 300 and 700, which the self-hosted files lack); Thriftly's own header and checkout stay as they are; `look.css` still holds the Buy the Look styles it needs.

## 18. Similar styles rule (8 Dec, approved)
On the product page, "You may also like · Similar styles" shows **6** styles: the same sub-category first, then the rest of the category; within each, in-stock first, then within half to double this price, then closest in price. Sale and discounted styles count like any other (compared on their current price). One card per style, never the style being viewed, never inactive products. Ties keep the shop's own order. Code: `pickSimilar` in `public/product.html`; test: `scripts/test-similar.js`.
