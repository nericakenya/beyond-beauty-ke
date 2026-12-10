/**
 * Meta (Facebook / Instagram) catalogue feed.
 *
 * buildFeed({ products, variantsByProduct, origin, deps }) -> { rows, excluded, warnings, stats }
 * toCsv(rows) -> CSV text for Commerce Manager
 *
 * Built from the SAME product data and colour logic the shop uses (routes/products.js), so
 * the catalogue always matches what a customer sees:
 *   - Draft products are left out (same rule as the live shop).
 *   - Products ticked "Split colours on shop" with 2+ active colours become ONE ROW PER COLOUR,
 *     sharing item_group_id = "<product ID>_group"
 *     (Meta rejects a group ID that is also some item's ID). Meta groups them as one item with colour options
 *     and shows the right colour photo in ads. Every other product stays ONE ROW, with
 *     id = the product's Airtable record ID (the same ID as the earlier exports).
 *   - Sold-out items stay in the feed as "out of stock" (Meta stops advertising them and keeps
 *     their history), rather than disappearing.
 *   - Images: Meta only accepts JPEG and PNG, so WebP/AVIF/GIF photos are skipped (the next
 *     usable photo becomes the main image). Image links point at our own stable
 *     /feed/img/<attachment id>.jpg URL, because Airtable's own links expire after ~2 hours.
 */

const CURRENCY = 'KES';

const COLUMNS = [
  'id', 'item_group_id', 'title', 'description', 'availability', 'inventory', 'condition',
  'price', 'sale_price', 'link', 'image_link', 'additional_image_link', 'brand',
  'google_product_category', 'product_type', 'color', 'material', 'status', 'visibility',
  'custom_label_0', 'custom_label_1', 'custom_label_2', 'custom_label_3',
];

// Google product taxonomy (text form, accepted by Meta). First match wins; checked against
// "<category> > <sub-category> > <secondary>" in lower case.
const GOOGLE_CATEGORY = [
  [/bag charms/,                'Apparel & Accessories > Handbag & Wallet Accessories'],
  [/backpacks/,                 'Luggage & Bags > Backpacks'],
  [/makeup bags/,               'Luggage & Bags > Cosmetic & Toiletry Bags'],
  [/bags & wallets/,            'Apparel & Accessories > Handbags, Wallets & Cases > Handbags'],
  [/jewellery boxes/,           'Home & Garden > Household Supplies > Storage & Organization'],
  [/> earrings/,                'Apparel & Accessories > Jewelry > Earrings'],
  [/> necklaces/,               'Apparel & Accessories > Jewelry > Necklaces'],
  [/> rings/,                   'Apparel & Accessories > Jewelry > Rings'],
  [/> jewellery/,               'Apparel & Accessories > Jewelry'],
  [/sunglasses/,                'Apparel & Accessories > Clothing Accessories > Sunglasses'],
  [/frames & art/,              'Home & Garden > Decor > Picture Frames'],
  [/hair extensions/,           'Health & Beauty > Personal Care > Hair Care'],
  [/hair care|^hair/,           'Health & Beauty > Personal Care > Hair Care'],
  [/fragrance/,                 'Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne'],
  [/makeup/,                    'Health & Beauty > Personal Care > Cosmetics > Makeup'],
  [/bath & body/,               'Health & Beauty > Personal Care > Cosmetics > Bath & Body'],
  [/skincare|sun care|tools & devices/, 'Health & Beauty > Personal Care > Cosmetics > Skin Care'],
  [/^beauty/,                   'Health & Beauty > Personal Care'],
];

const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const money = (n) => `${Number(n).toFixed(2)} ${CURRENCY}`;

function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows) {
  const lines = [COLUMNS.join(',')];
  rows.forEach(r => lines.push(COLUMNS.map(c => csvEscape(r[c])).join(',')));
  return lines.join('\r\n') + '\r\n';
}

// ── images ──
function extFor(img) {
  const m = (img.mime || '').toLowerCase();
  if (m === 'image/jpeg' || m === 'image/jpg') return 'jpg';
  if (m === 'image/png') return 'png';
  if (!m) {                                       // no type recorded: fall back to the file name
    const e = (String(img.filename || '').split('.').pop() || '').toLowerCase();
    if (e === 'jpg' || e === 'jpeg') return 'jpg';
    if (e === 'png') return 'png';
  }
  return null;
}

// Usable photos in display order, as { att_id, ext }. Skips WebP/AVIF/GIF and duplicates.
function usableImages(images) {
  const seen = new Set();
  const out = [];
  (images || []).forEach(img => {
    const ext = extFor(img);
    if (!ext || !img.att_id || seen.has(img.att_id)) return;
    seen.add(img.att_id);
    out.push({ att_id: img.att_id, ext });
  });
  return out;
}

const imageUrl = (origin, i) => `${origin}/feed/img/${i.att_id}.${i.ext}`;

// ── text ──
function cleanDescription(text, title) {
  let d = flat(String(text || '').replace(/^\s*-\s+/gm, '• '));
  if (d.length > 5000) d = d.slice(0, 4997).replace(/\s+\S*$/, '') + '...';
  return d || title;
}

function priceBand(price) {
  if (price == null) return '';
  if (price < 1000) return 'Under 1000';
  if (price < 3000) return '1000-2999';
  if (price < 6000) return '3000-5999';
  return '6000 and over';
}

function googleCategory(p) {
  const path = [p.cat_name, p.sub_name, p.sec_name].filter(Boolean).join(' > ').toLowerCase();
  const hit = GOOGLE_CATEGORY.find(([re]) => re.test(path));
  return hit ? hit[1] : '';
}

// ── the feed ──
function buildFeed({ products, variantsByProduct, origin, deps }) {
  const { buildColourGroups, applySale, nameWithColour } = deps;
  const rows = [];
  const excluded = [];
  const warnings = [];
  const skip = (p, reason) => excluded.push({ id: p.id, name: p.name || '(untitled)', reason });

  for (const p of products) {
    const title0 = flat(p.name);
    if (p.status === 'Draft') { skip(p, 'Draft'); continue; }
    if (!title0) { skip(p, 'no title'); continue; }
    if ((p.badge_flags || []).includes('Coming Soon')) { skip(p, 'Coming Soon (not buyable yet)'); continue; }

    const variants = applySale(p, (variantsByProduct.get(p.id) || []));
    const groups = p.split_colours ? buildColourGroups(p, variants) : [];

    const common = {
      condition: 'new',
      brand: flat(p.brand) || 'Beyond Beauty',
      google_product_category: googleCategory(p),
      product_type: [p.cat_name, p.sub_name, p.sec_name].filter(Boolean).join(' > '),
      material: flat(p.materials).slice(0, 200),
      status: 'active',
      visibility: 'published',
      custom_label_0: p.cat_name || '',
    };

    const make = ({ id, groupId, title, link, images, price, original, stock, colour }) => {
      const usable = usableImages(images);
      if (!usable.length) return { problem: 'no JPEG/PNG photo (only WebP/AVIF/GIF or none)' };
      if (price == null || !(price > 0)) return { problem: 'no price' };
      const onSale = original != null && original > price;
      const label = (p.badges || []).find(b => ['Sale', 'New In', 'Selling Fast'].includes(b)) || (onSale ? 'Sale' : '');
      const qty = Math.max(Number(stock) || 0, 0);
      return {
        row: {
          ...common,
          id, item_group_id: groupId, title: title.slice(0, 200),
          description: cleanDescription(p.description, title),
          availability: qty > 0 ? 'in stock' : 'out of stock',
          inventory: qty,
          price: money(onSale ? original : price),
          sale_price: onSale ? money(price) : '',
          link,
          image_link: imageUrl(origin, usable[0]),
          additional_image_link: usable.slice(1, 20).map(i => imageUrl(origin, i)).join(','),
          color: colour || '',
          custom_label_1: label,
          custom_label_2: priceBand(price),
          custom_label_3: qty === 1 ? 'Last piece' : '',
        },
      };
    };

    if (groups.length >= 2) {
      for (const g of groups) {
        const title = flat(nameWithColour(title0, g.colour));
        const r = make({
          id: `${p.id}_${slug(g.colour)}`, groupId: `${p.id}_group`, title,
          link: `${origin}/product?id=${p.id}&colour=${encodeURIComponent(g.colour)}`,
          images: g.images, price: g.price, original: g.original_price, stock: g.stock, colour: g.colour,
        });
        if (r.row) rows.push(r.row); else skip({ id: `${p.id}_${slug(g.colour)}`, name: `${title0} (${g.colour})` }, r.problem);
      }
    } else {
      const active = variants.filter(v => v.active);
      const colours = [...new Set(active.map(v => v.colour).filter(Boolean))];
      const stock = p.total_stock_quantity != null ? p.total_stock_quantity : active.reduce((s, v) => s + Math.max(v.stock_quantity || 0, 0), 0);
      const r = make({
        id: p.id, groupId: '', title: title0,
        link: `${origin}/product?id=${p.id}`,
        images: p.images, price: p.price, original: p.original_price,
        stock: p.sold_out ? 0 : stock, colour: colours.length === 1 ? colours[0] : '',
      });
      if (r.row) rows.push(r.row); else skip(p, r.problem);
    }
  }

  // Data-quality checks (still in the file, but worth fixing in Airtable)
  rows.forEach(r => {
    if (r.description === r.title) warnings.push(`"${r.title}": no description, using the title`);
    if (!r.google_product_category) warnings.push(`"${r.title}": no Google category match (${r.product_type || 'no category'})`);
  });
  const ids = new Set();
  rows.forEach(r => { if (ids.has(r.id)) warnings.push(`duplicate id ${r.id}`); ids.add(r.id); });

  const stats = {
    products: products.length,
    rows: rows.length,
    inStock: rows.filter(r => r.availability === 'in stock').length,
    outOfStock: rows.filter(r => r.availability === 'out of stock').length,
    colourRows: rows.filter(r => r.item_group_id).length,
    onSale: rows.filter(r => r.sale_price).length,
    excluded: excluded.length,
  };
  return { rows, excluded, warnings, stats };
}

module.exports = { buildFeed, toCsv, usableImages, COLUMNS };
