# Test looks and test checklist

## Test looks (Janet fills this in)

These are existing products whose photos already show several items we stock. Each becomes a Looks row with Status = **Preview**, so it only shows on the live site with `?looks=preview` added to the product page address.

Aim for 3 to 5 looks that between them cover: an item with sizes (e.g. a ring), an item that is low in stock or sold out, and a look whose full total crosses KSh 9,500.

| # | Hero product (name or link) | Photo to use (which gallery image) | Other items in the photo (product + colour, in display order) | Anything special to test |
| --- | --- | --- | --- | --- |
| 1 |  |  |  |  |
| 2 |  |  |  |  |
| 3 |  |  |  |  |
| 4 |  |  |  |  |
| 5 |  |  |  |  |

If this table is empty when Claude Code starts, it should ask Janet for the products, or offer to list products from Airtable whose photos might qualify (it cannot see what is in a photo by itself unless Janet shares the images).

The designs use this example look (for reference, not necessarily real stock): Amber Slouch Bag KSh 3,999 (hero), Faux Pearl Hoop Earrings KSh 1,200, Diamante Ringlet Pendant Necklace KSh 1,350, Mosaic Multi-Gem Ring KSh 1,350 (sizes 6, 7, 8).

## Test checklist

Run on a phone-sized (390px), tablet (834px) and desktop (1440px) window.

**Display**
- [ ] Product with no look: page identical to before (no button, no buy-bar link, no extra request errors).
- [ ] Preview look hidden without `?looks=preview`, shown with it.
- [ ] Button sits under "Order on WhatsApp", stone background, hanger icon, correct item count.
- [ ] Sticky buy bar shows the "Buy the look · N items" link (mobile, tablet).
- [ ] Look opens on every product in it, not only the hero; hero product's own row is first and tagged THIS ITEM.
- [ ] Mobile photo strip keeps the items in frame (Photo Focus works).

**Sheet**
- [ ] Bottom sheet on mobile, centred 640px sheet on tablet, 960px two-column pop-up on desktop.
- [ ] Closes with X, scrim tap, Esc (and swipe down on mobile); focus returns to the button; page behind does not scroll.
- [ ] In-stock items pre-ticked; count and total update on every tick.
- [ ] Item already in the bag shows ✓ IN BAG and is excluded from count and total.
- [ ] Sized item shows a size dropdown; "Add N to bag" without a size highlights that row and adds nothing.
- [ ] Sold-out item: bottom, unticked, faded, Notify me, excluded.
- [ ] Free-delivery line maths correct against KSh 9,500, including when the bag already has other items; switches to "qualifies" message above 9,500.
- [ ] Nothing ticked → "SELECT ITEMS TO ADD" disabled; all in bag → "ALL ITEMS ARE IN YOUR BAG" disabled.

**Adding**
- [ ] Row ADD adds one item, row flips to IN BAG, sheet stays open.
- [ ] "Add N to bag" adds all ticked items, closes the sheet, opens the bag with the confirmation strip.
- [ ] Repeat add raises quantity, never duplicates a line; size shows on the bag line.
- [ ] Stock limit respected; a failed item is named in the bag strip.
- [ ] Header bag count updates.

**WhatsApp**
- [ ] Opens wa.me/254114481515 with look name, items, sizes, total in the usual message format.

**Orders and tracking**
- [ ] Test order: each look line has the Look link on Order Items in Airtable.
- [ ] Bag, checkout and order API all use KSh 9,500 and the same fees.
- [ ] Events fire once each with look ID: look_view, look_open (with source), look_item_toggle, add_to_cart, add_all_to_cart (+ one add-to-cart per item), look_whatsapp, purchase.

**Quality**
- [ ] Product page first render not delayed by the looks request.
- [ ] Keyboard only: can open, tick, choose size, add, close.
- [ ] No console errors.
