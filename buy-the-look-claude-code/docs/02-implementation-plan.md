# Buy the Look — Implementation Plan (product page, V1)

**Status (7 Dec 2026):** Phase 0 done. Phases 1 (delivery setting only), 2, 3 and 4 are built and tested against fixture data on branch `feature/buy-the-look`; checkout look tracking from Phase 5 is in. The Looks table exists in Airtable (empty). Waiting on Janet: which photos become the test looks (candidates in `04-photo-candidates.md`). Order Items → Look is dropped from V1 (spec section 5).

Work in this order. Stop at each **checkpoint** and show Janet the result before moving on. Keep every change behind Preview status until Janet says go live.

## Phase 0 — Explore and confirm (no code changes)

1. Map the codebase: server entry, `routes/products.js`, `routes/homepage.js`, `routes/orders.js`, the Airtable client and caches, `public/product.html` and its scripts, the bag drawer, checkout page, `bb_cart` format, `bbTrack`, the WhatsApp message helper, CSS files.
2. Check every assumption in spec section 6 and list anything that differs.
3. Find where the free-delivery threshold and fees are defined (spec section 4 lists three conflicting values).
4. Check whether the live CSS already has the design-system classes used in the designs (`bb-sheet`, `bb-look__*`, `bb-delivery`, `bb-buybar`, `bb-panel`, `bb-bagline`, `bb-select`, `bb-button--sm`…). Compare with `design/styles/bundle.css`.
5. Check how the Airtable schema is changed in this project (by hand in the Airtable UI, or by script/API). Do not create tables or fields without asking.

**Checkpoint 0:** a short written plan: files to touch, assumptions confirmed or corrected, the threshold fix, the CSS gap, questions.

## Phase 1 — Groundwork

1. One shared free-delivery setting: threshold KSh 9,500; fees Nairobi 350, Greater Nairobi 450, rest of Kenya 500. Bag drawer, checkout page and order API all read it. The order API must still re-price on the server.
2. Airtable (with Janet's go-ahead, or give her exact click-steps): Looks table (spec section 5) and Order Items → Look link field.
3. Create the test looks from `03-test-looks.md` with Status = Preview.

**Checkpoint 1:** threshold consistent everywhere (show where it is read); test looks exist.

## Phase 2 — API

1. `GET /api/products/:id/looks` (spec section 6). Preview looks only when `?looks=preview` is passed through from the page URL.
2. Apply all display rules on the server (spec section 4): hide Draft / Coming Soon / no-price items, sold-out items sorted last and flagged, hide a look when only the viewed product is buyable, hero look first.
3. Suggested response shape (adjust to existing naming conventions):

```json
{
  "looks": [{
    "id": "recXXXX", "slug": "amber-slouch-weekend", "name": "Amber slouch weekend",
    "image": { "url": "…", "focus": "50% 35%" },
    "isHero": true,
    "items": [{
      "productId": "…", "variantId": "…", "sku": "…", "name": "Amber Slouch Bag",
      "colour": "Amber", "price": 3999, "salePrice": null,
      "thumbnail": "…", "url": "/product.html?id=…",
      "isViewedProduct": true,
      "stock": 2, "soldOut": false,
      "sizes": [] 
    }, {
      "name": "Mosaic Multi-Gem Ring", "price": 1350,
      "sizes": [{ "label": "6", "sku": "…", "stock": 3 }, { "label": "7", "sku": "…", "stock": 1 }]
    }]
  }]
}
```

4. Cache in line with the existing product cache.

**Checkpoint 2:** sample responses for each test look, plus one product with no look (empty array) and one edge case (sold-out item).

## Phase 3 — Product page UI

1. Fetch looks after the product renders; render nothing when none come back.
2. Entry points: the stone "BUY THE LOOK · N items" button under "Order on WhatsApp" (all sizes); the "Buy the look · N items" link in the sticky buy bar (mobile and tablet).
3. Sheet component per spec 3.3–3.4, matching the PNGs in `design/screens/` and the HTML in `design/reference-html/`: bottom sheet on mobile, 640px centred sheet on tablet, 960px two-column pop-up on desktop.
4. State: ticked set, per-row size choice, in-bag detection against `bb_cart` (same variant + size), count, total, free-delivery progress.
5. Dialog behaviour: scrim, close button, Esc, swipe-down on mobile, focus trap and return, body scroll lock.
6. Every state in spec 3.5 and section 4, including the two not-designed disabled states.

**Checkpoint 3:** screenshots at 390, 834 and 1440px of: page on load, sheet default, size-needed state, a sold-out row, nothing ticked, all in bag. Compare side by side with `design/screens/`.

## Phase 4 — Adding to the bag

1. `addLookItems(items, lookId)` reusing the bag's SKU matching; stores `look_id` per line; returns what was added and what failed.
2. Single ADD per row; "Add N to bag" with the size-needed guard.
3. On success: close sheet, open bag with the confirmation strip and progress line (spec 3.5 step 4); header count updates.
4. WhatsApp look message via the existing helper.

**Checkpoint 4:** a walk-through (GIF or screenshots) of add-one, add-all, size-needed then add, and the bag after.

## Phase 5 — Orders and tracking

1. `routes/orders.js`: pass `look_id` to Order Items → Look.
2. `bbTrack` events per spec section 6, including one standard add-to-cart per item on add-all.

**Checkpoint 5:** one test order with look lines (show the Airtable records), and the events seen in GTM preview / dataLayer.

## Phase 6 — QA

Run every item in `03-test-looks.md` → "Test checklist" and report pass/fail. Check performance: the product page's first render must not wait on the looks request.

## Rules for the build

- Mobile first; match the V2 designs; reuse existing design-system classes and tokens, never invent new colours or fonts.
- Do not build anything from the canvas Archive page (old inline panel / accordion designs).
- Do not change behaviour for products with no look.
- Prices and stock are always re-checked on the server at order time.
- Small, reviewable commits on a feature branch (`feature/buy-the-look`). Do not push or deploy without Janet's OK.
