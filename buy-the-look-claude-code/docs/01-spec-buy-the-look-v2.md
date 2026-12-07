# Buy the Look — Product and Design Spec (V2)

As of 7 Dec 2026 · Owner: Janet, Beyond Beauty KE

Source of truth: the Claude Doc "Buy the Look — Product Spec" (https://claude.ai/artifact/YFBFCVKUxkUUueswjMshNk). This file is a copy for the build. If they disagree, ask Janet.

Designs: the "Beyond Beauty — Mobile Page Designs" canvas (https://claude.ai/artifact/6u4dwmJJvY6hQG1BAPDfBD), page "2 · Product", row "Product page · Buy the Look". Local copies are in `../design/` (see `../design/README.md`).

---

## 1. Summary

Buy the Look lets a shopper buy every Beyond Beauty KE item shown in a styled product photo, one at a time or all at once, without leaving the product page. It is modelled on the ASOS feature and adapted to our catalogue, bag and WhatsApp ordering.

Build order:

1. **Version 1 (this build):** a "Buy the Look" button on the product page that opens the look in a bottom sheet (a pop-up on desktop), with a checkbox per item, an "Add 3 to bag · KSh 3,900" button showing the live total, and a free-delivery progress bar.
2. **Version 2 (later):** tappable tags on the photo, "Complete the look" in the bag, the home-page Buy the Look section, a test of a 5% full-look discount.
3. **Version 3 (later):** shareable look pages at `/looks/:slug` for Instagram and WhatsApp.

Three choices shape the design:

- **A look belongs to a photo, not a product.** One look record appears on the page of every product in it.
- **Items stay separate lines in the bag.** No bundle SKU, so stock, cost of goods and returns work exactly as today.
- **The launch incentive is free delivery, not a discount.** Free delivery is over **KSh 9,500** (settled in the V2 designs).

Not in scope: automatic or AI-generated looks, bundle SKUs or bundle-only pricing, looks containing items we do not stock, the home-page Buy the Look section (three variants exist on the canvas's Browse page; they are Version 2).

## 2. Goals and metrics

Goal: higher average order value (AOV) by raising items per order.

| Metric | Definition |
| --- | --- |
| AOV (primary) | Order subtotal, orders with a look item vs orders without |
| Items per order | Units per order, same split |
| Look attach rate | Orders with 2+ items from one look ÷ orders with any look item |
| Look open rate | Sessions that open the look ÷ sessions that saw the Buy the Look button |
| Add-all share | "Add N to bag" taps ÷ all adds from the look (including single ADD taps) |
| Product page conversion (guardrail) | Add-to-bag rate on pages with a look vs before launch |

Order volume is too low for a split test; compare before/after launch and read attach rate directly.

## 3. Customer experience

The product page gains one new button, "Buy the Look". It opens the look over the page: a bottom sheet on phone and tablet, a pop-up on desktop. The shopper ticks the items they want, adds them in one tap, and lands in the bag.

### 3.1 Design reference (V2)

| Screen | Mobile (390px) | Tablet (834px) | Desktop (1440px) |
| --- | --- | --- | --- |
| Product page on load, accordions closed | Look-Product-Closed | Look-Product-Tablet | Look-Product-Desktop |
| Buy the Look sheet / pop-up | Look-Sheet | Look-Sheet-Tablet | Look-Sheet-Desktop |
| Bag after adding the look | Look-Bag | Look-Bag-Tablet | Look-Bag-Desktop |

Each name is an artboard on the canvas (`#artboard-<name>` after the canvas URL), a PNG in `design/screens/`, a browser-openable HTML in `design/reference-html/` and the original source in `design/canvas-source/<name>.dc.html`.

The older inline-panel and accordion designs (canvas Archive page: Look-Product, Look-Desktop, Look-Desktop-Accordion, Look-Desktop-Closed) are **not** in use. Do not build them.

### 3.2 Entry points on the product page

- **Buy the Look button.** Full-width stone (`--surface-stone` #e8e4df) button directly under "Order on WhatsApp": hanger icon, "BUY THE LOOK", then "· 4 items" in regular weight (`--ink-on-stone`). On desktop it sits in the right-hand details column under the same two buttons. It is an `<a>`/`<button>` with `aria-haspopup="dialog"` and `id="buy-the-look"`.
- **Sticky buy bar (mobile and tablet).** Under the price, an underlined "Buy the look · 4 items" link opens the same sheet. The bar (`bb-buybar`) appears once the main Add to Bag button has scrolled out of view. If the bar already exists on the live site, add only the link.
- Below the button: Product details, Care & maintenance and Delivery & returns accordions, all closed on load, then "Similar Styles".
- Both entry points render only when the product is in a look that passes the display rules (section 4). A product with no look shows today's product page unchanged.

### 3.3 Container by screen size

| | Mobile | Tablet | Desktop |
| --- | --- | --- | --- |
| Container | Bottom sheet (`bb-sheet`) over a dark scrim (`bb-scrim`), drag handle, max ~90% of screen height | Bottom sheet, 640px wide, centred (`.bb--tablet .bb-sheet`) | Pop-up, 960px wide, centred (`.bb--web .bb-sheet.bb-sheet--wide`), no handle |
| Look photo | Wide strip above the rows (358 × 88px, `object-fit: cover`, `object-position` 50% 35%) | Wide strip above the rows | Left column, 340px wide, spanning the rows |
| Footer | Fixed to the bottom of the sheet (`bb-sheet__foot`) | Fixed to the bottom of the sheet | Full width under both columns |
| Closing | Close (X), tap on scrim, swipe down, Esc | Close (X), scrim, Esc | Close (X), scrim, Esc |

The page behind must not scroll while the sheet is open.

### 3.4 What the sheet shows, top to bottom

1. **Header** (`bb-sheet__head`): "Buy the Look" in the serif italic (`bb-sheet__title bb-sheet__title--serif`, 28px), the item count ("4 items", muted), and a close button (`bb-icon-btn`, `aria-label="Close"`).
2. **The look photo.**
3. **One row per item**, the viewed product first with a gold "THIS ITEM" tag (`bb-look__tag`, `--gold-print` #916a2e). Each row: 22px checkbox (`bb-look__check`, labelled "Include <name>"), 51 × 68px thumbnail, name, price (muted), and ONE action on the right:
   - "✓ IN BAG" (muted, 12px, letter-spaced) when that exact variant (and size) is already in the bag;
   - a small outline "ADD" button (`bb-button bb-button--outline bb-button--sm`) that adds that item on its own;
   - a size dropdown (`bb-select`, 96 × 44px, `aria-label="<Item> size"`) when the item has sizes and none is chosen yet.
   Rows are separated by 1px `--hairline` rules, 10px × 16px padding, min 44px tap targets.
4. **Fixed footer:**
   - free-delivery line with a van icon and 3px progress bar (`bb-delivery__text`, `bb-delivery__track`, `bb-delivery__fill`): "Spend KSh 1,601 more for free delivery", or "Your order qualifies for free delivery" once it does;
   - "3 more items selected" (left, muted) and the total (right, `price-large`): KSh 3,900;
   - primary button "ADD 3 TO BAG · KSH 3,900" (`bb-button bb-button--primary bb-button--block`);
   - text button "ORDER THIS LOOK ON WHATSAPP" (`bb-button bb-button--text bb-button--block`).

**Selection maths.** In-stock items start ticked. The count, total and primary button cover only ticked items that are not already in the bag. The free-delivery line uses `bag subtotal + those items` against KSh 9,500.

Worked example from the design: Amber Slouch Bag (KSh 3,999) is already in the bag. Earrings (1,200), necklace (1,350) and ring (1,350) are ticked → button "KSh 3,900". The bag would hold 7,899 → "Spend KSh 1,601 more", bar at 83%.

### 3.5 Adding to the bag

1. A row's "ADD" adds that item alone. The row switches to "✓ IN BAG", the footer recalculates, the sheet stays open.
2. If a ticked item still needs a size when "Add N to bag" is tapped, **nothing is added**. That row gets `--surface-soft` (#f5f3f0) background, its dropdown a 2px `--ink` border, the line "Choose a size to add this item" (500 weight, ink) appears under the price, and the sheet scrolls the row into view and focuses the dropdown. Tapping again after choosing adds everything.
3. When every ticked item can be added, the sheet closes and the bag opens: full screen on mobile, a right-hand panel (`bb-panel`) 400px on tablet, 440px on desktop.
4. The bag shows a confirmation strip "✓ 4 items from the look added to your bag" plus the same free-delivery progress line. Lines show the chosen size ("Mosaic Multi-Gem Ring · Size 7"), a quantity stepper and Remove. Footer: Subtotal, "Delivery: Worked out at checkout", "CHECKOUT · KSH 7,899", "CONTINUE SHOPPING". The header bag count updates. (Copy of the strip when only some items were newly added is an open question — use the design copy for now.)
5. Not in the designs, build plainly: nothing ticked → primary button disabled, "SELECT ITEMS TO ADD"; every ticked item already in the bag → disabled, "ALL ITEMS ARE IN YOUR BAG".

### 3.6 Order the look on WhatsApp

"ORDER THIS LOOK ON WHATSAPP" opens `https://wa.me/254114481515` with a pre-filled message: the look name, each ticked item with size, and the total. Reuse the wording/helper of the existing single-product WhatsApp message so Joy (sales) confirms it the same way. If a ticked item needs a size, apply the same size-needed behaviour as 3.5 step 2 before opening WhatsApp.

### 3.7 Accessibility

- The sheet is a dialog: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` its title. Focus moves in on open, is trapped while open, and returns to the opener on close. Esc closes.
- Every checkbox is labelled with its item; every tap target ≥ 44px; text contrast as in the design system.

## 4. Rules and edge cases

A look is shown only when the shopper can buy a set from it: the viewed product plus at least one other item in stock.

| Situation | Behaviour |
| --- | --- |
| Item has one variant | Added directly, no selector |
| Item has several colours | The colour worn in the photo (the linked variant) is the one added; no colour picker in the row |
| Item has several sizes (rings, lengths) | Size dropdown replaces ADD; required before that item can be added, alone or with the rest |
| Item is sold out | Row moves to the bottom, unticked and disabled, thumbnail 50% opacity, text muted (`bb-look__row--sold-out`), "Notify me" using the existing back-in-stock form. Excluded from count, total and primary button |
| Item is Draft, Coming Soon or has no price | Hidden from the look |
| Only the viewed product is left in stock | Whole look and its entry points hidden |
| Viewed product is sold out, others are not | Look still shows |
| Stock is lower than the quantity already in the bag | Item not added; row says how many are left |
| Product is in more than one look | Show one look: where it is the hero, else the newest |
| Item (same variant and size) already in the bag | Row stays ticked, shows "✓ IN BAG", left out of count and total — never added twice |
| Shopper unticks every item | Primary and WhatsApp buttons disabled; primary reads "SELECT ITEMS TO ADD" |
| Stock runs out between opening and adding | The others are added; the bag strip says which item could not be added and why |
| Shopper removes look items in the bag | Nothing special (no discount in V1) |

**Pricing.** Each item at its normal website price (including any sale price). The sheet total is a plain sum. No look discount in V1.

**Free delivery: KSh 9,500.** Announcement bar: "Free delivery on orders over KSh 9,500". Delivery & returns: Nairobi KSh 350, Greater Nairobi KSh 450, rest of Kenya KSh 500, free over KSh 9,500. The site code currently uses three figures (KSh 5,000 in the bag drawer, KSh 9,500 on checkout, KSh 3,000 in the order API, fee KSh 200 vs 250 elsewhere). **All must read one shared setting before the progress bar goes live.**

## 5. Data in Airtable

New table **Looks**:

| Field | Type | Purpose |
| --- | --- | --- |
| Look Name | Text | Internal name, e.g. "Amber slouch weekend" |
| Slug | Text | Tracking and, later, the look page address |
| Look Image | Attachment | The styled photo shown in the sheet; usually the hero product's first gallery photo |
| Photo Focus | Text (optional) | Crop centre, e.g. "50% 35%" (default). Mobile shows a wide strip, so items must stay in frame |
| Hero Product | Link to Products | The product whose page shows this look first |
| Items | Link to Variants (several) | The exact colour of each item in the photo, in display order |
| Status | Single select: Draft, Preview, Live | Draft hidden. Preview shows only with `?looks=preview` on the page URL (for testing on the live site). Live shows to everyone |
| Start / End date | Date | Optional, for seasonal looks |
| Items in stock | Rollup | Flags looks that have gone thin |

- Linking to a Variant pins the colour; sizes of that colour come from the site automatically.
- Variants stay read-only mirrors of Stock Items; Looks only link to them.
- The look appears on every contained product's page; nothing is set on Products.
- The existing Collections table is not reused.
- **Order Items** gets one optional link field, **Look**, filled when a line came from the Buy the Look sheet.

Creating a look: pick a photo with 2–5 stocked items → add a Looks row (name, slug, photo, hero, variants in order) → Status = Preview, check with `?looks=preview` → Status = Live.

## 6. Technical approach (assumed codebase — verify first)

Assumed from earlier work on the site: Node/Express API with `routes/*.js`, a static `public/product.html`, Airtable as the data store with product/variant caches, the bag in `localStorage` as `bb_cart`, tracking through a `bbTrack` helper into GTM → GA4 + Meta Pixel. Confirm each before building.

**API**

- New `GET /api/products/:id/looks` in `routes/products.js`. Returns Live looks containing the product (plus Preview looks when `?looks=preview` is passed), hero look first; the page shows the first.
- Each look carries its photo, photo focus and items: product ID, variant ID, SKU, name, colour, price (and sale price), thumbnail, stock, sizes available in that colour with stock per size.
- Items are resolved against the existing product and variant caches, the way `routes/homepage.js` resolves collections. Display rules (section 4) applied on the server.

**Product page (`public/product.html`)**

- Request looks after the main product renders, so the look never delays first view. Render the button and buy-bar link only when a look comes back.
- One sheet component for all screen sizes using the design-system classes (`bb-scrim`, `bb-sheet`, `bb-sheet--wide` on desktop, `bb-look__check`, `bb-look__tag`, `bb-look__row--sold-out`, `bb-delivery`, `bb-button`, `bb-select`) and the site's existing breakpoints. If the live site does not yet have these classes, port the needed rules from `design/styles/bundle.css` and tokens from `design/styles/tokens.css`.
- Shared `addLookItems(items, lookId)`: adds one or many lines, reuses the bag's SKU matching (a repeat add raises quantity, never duplicates), reports items it could not add.
- The collection page's existing "Add all" adds products without a SKU — do not reuse it as is; the look version must add the pinned variant and chosen size.
- WhatsApp look message built by the same helper as the single-product message.

**Bag and checkout**

- Bag lines added from a look store `look_id`; nothing else in `bb_cart` changes.
- `routes/orders.js` passes `look_id` through to the Order Items record (Look link).
- Free-delivery threshold and fee move to one shared setting read by the bag drawer, checkout page and order API.
- The bag drawer gains the confirmation strip, shown when opened by the look.

**Tracking (`bbTrack`)**

| Event | Fired when | Key data |
| --- | --- | --- |
| `look_view` | Half the Buy the Look button is on screen (once per page view) | look, product, item count |
| `look_open` | Sheet opened | look, product, source (`button` / `buybar`) |
| `look_item_toggle` | Box ticked or unticked | look, SKU, state |
| `add_to_cart` | One item added with a row's ADD | existing fields + look, source `look` |
| `add_all_to_cart` | "Add N to bag" tapped | look, count, value |
| `look_whatsapp` | WhatsApp look button tapped | look, count, value |
| `purchase` | Order placed | existing fields + look per line |

`add_all_to_cart` must also send one standard add-to-cart per item so Meta catalogue ads count every product.

## 7. Rollout

1. **Groundwork.** One free-delivery threshold (KSh 9,500) everywhere. Create the Looks table and the Order Items → Look field. Start recording baseline AOV and items per order.
2. **Build and test (this package).** Build behind Preview status using existing products whose photos already show several stocked items. Test on mobile, tablet and desktop.
3. **Version 1 launch.** Switch tested looks to Live; grow to 8–10 looks on best-selling bags.
4. **Review after six weeks.**
5. Version 2, then Version 3.

## 8. Open questions

- Which products get the first 8 to 10 Live looks after the test looks?
- Is skincare included as routines ("Buy the routine"), or is V1 fashion and accessories only?
- Is a full-look discount acceptable on margin, and at what level?
- When only some of the look was newly added, should the bag strip say "3 items added" or keep "4 items from the look added to your bag" as designed?
- Should a row's name or thumbnail link to that product's page? The V2 rows are not linked.
