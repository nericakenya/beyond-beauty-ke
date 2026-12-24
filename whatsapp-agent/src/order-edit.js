// Changes to an EXISTING order, only on Janet's instruction (#tell). Joy never edits orders for a
// customer on her own: customers who want a change still go through handoff_to_human.
//
// Every figure is worked out here from live shop data, never by the model:
//  • a swapped or added item is priced at today's price; items left alone keep the price the customer saw;
//  • a change that moves the order total is refused unless Janet's instruction approved the new total
//    (approve_price_change), and is never made on an order that is already paid;
//  • only Pending orders can be edited; orders with a promo/discount are changed by hand.
const { config } = require('./config');
const airtable = require('./airtable');
const shop = require('./shop');
const { deliveryFee, zoneFromLabel } = require('./delivery');

const T = config.airtable.tables;
const VARIANTS_TABLE = 'tblnUje4pZyI53p2C';
const EDITABLE_STATUS = new Set(['Pending']);
const ksh = n => `KSh ${Number(n || 0).toLocaleString('en-KE')}`;
const first = v => (Array.isArray(v) ? v[0] : v);
const stamp = (now = new Date()) => new Date(now.getTime() + 3 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16);

const labelOf = l => `${l.name}${l.option && l.option !== 'Standard' ? ` (${l.option})` : ''}`;

// ── Reading an order ──────────────────────────────────────────────────────────────────
// Lines are numbered 1, 2, … in the order Airtable lists them; Joy refers to a line by that number.
async function readLines(rec, d = { airtable, shop }) {
  const ids = rec.fields['Order Items'] || [];
  const lines = [];
  for (const [i, id] of ids.entries()) {
    const it = await d.airtable.get(T.orderItems, id);
    const productId = it.fields.Product?.[0] || null;
    const variantId = it.fields.Variant?.[0] || null;
    const product = productId ? await d.shop.product(productId).catch(() => null) : null;
    const sku = variantId ? first((await d.airtable.get(VARIANTS_TABLE, variantId).catch(() => ({ fields: {} }))).fields.SKU) || null : null;
    const option = product?.options?.find(o => o.code === sku)?.option || null;
    lines.push({
      n: i + 1, id, item_name: it.fields.Item || '',
      product_id: productId, variant_id: variantId, code: sku || productId,
      name: product?.name || it.fields.Item || 'Item', option,
      qty: Number(it.fields.Quantity) || 1, unit_price: Number(it.fields['Unit Price']) || 0,
    });
  }
  return lines;
}

// The delivery area is only stored in the order's Notes ("Area: Greater Nairobi; payment on delivery.")
const zoneOf = rec => zoneFromLabel((String(rec.fields.Notes || '').match(/Area:\s*([^;\n]+?)\s*;/) || [])[1]);

// What the order looks like now (for get_order, and the "before" half of a change)
function describe(rec, lines) {
  const f = rec.fields;
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const editable = EDITABLE_STATUS.has(f.Status || 'Pending');
  return {
    ref: f['Web Ref'] || null, order_number: f['Order Number'] || null,
    status: f.Status || 'Pending', payment_status: f['Payment Status'] || null,
    editable, ...(editable ? {} : { not_editable_because: `The order is ${f.Status}; Joy only edits Pending orders.` }),
    lines: lines.map(l => ({ line: l.n, product: l.name, option: l.option, code: l.code, qty: l.qty, unit_price: l.unit_price, line_total: l.qty * l.unit_price })),
    subtotal, discount: Number(f.Discount) || 0, delivery_fee: Number(f['Delivery Fee']) || 0,
    total: subtotal - (Number(f.Discount) || 0) + (Number(f['Delivery Fee']) || 0),
    delivery_address: f['Delivery Address'] || null,
  };
}

// ── Looking up the options a change points at ─────────────────────────────────────────
// Returns { UPPERCODE: { code, product_id, variant_id, name, option, colour, price, stock } | { error } }
async function lookUp(codes, d = { shop }) {
  const found = {};
  for (const raw of [...new Set(codes.filter(Boolean).map(c => String(c).trim()))]) {
    const hit = await d.shop.resolveCode(raw).catch(() => null);
    const key = raw.toUpperCase();
    if (!hit) { found[key] = { error: `No product option found for code ${raw}.` }; continue; }
    if (hit.ambiguous) { found[key] = { error: `${hit.product.name} comes in several options — use one of these codes: ${hit.ambiguous.map(a => `${a.code} (${a.option})`).join(', ')}.` }; continue; }
    const { price } = d.shop.priceOf(hit.product, hit.variant);
    const stock = d.shop.stockOf(hit.product, hit.variant);
    found[key] = {
      code: hit.variant?.sku || hit.product.id, product_id: hit.product.id, variant_id: hit.variant?.id || null,
      name: hit.product.name, option: hit.variant ? d.shop.variantLabel(hit.variant) : 'Standard',
      price, in_stock: stock.in_stock, stock: stock.qty ?? null,
    };
  }
  return found;
}

// ── The plan: pure, no network. Decides what would change, or why it can't. ──────────
// changes: [{ action: 'swap'|'set_quantity'|'remove'|'add', line?, to_code?, code?, qty? }]
function plan({ lines, changes = [], found = {}, zone = null, fee = 0, discount = 0, status = 'Pending', paid = false, approvePriceChange = false, address = null }) {
  const problems = [];
  if (!EDITABLE_STATUS.has(status || 'Pending')) problems.push(`The order is ${status}, so Joy can't edit it. Janet has to change it in Airtable.`);
  const work = lines.map(l => ({ ...l, old: { ...l }, removed: false, changed: false, added: false }));
  const steps = [];
  const live = () => work.filter(w => !w.removed);
  const foundFor = code => found[String(code || '').trim().toUpperCase()];

  for (const ch of changes) {
    const act = ch.action;
    const L = act === 'add' ? null : work.find(w => w.n === Number(ch.line) && !w.removed);
    if (act !== 'add' && !L) { problems.push(`There is no line ${ch.line} on this order (lines: ${live().map(w => `${w.n} = ${labelOf(w)}`).join('; ')}).`); continue; }
    const qty = ch.qty == null ? null : Math.floor(Number(ch.qty));
    if (qty != null && !(qty >= 1)) { problems.push(`Quantity must be 1 or more${act === 'remove' ? '' : ' (to take an item off, use remove)'}.`); continue; }

    if (act === 'remove') {
      if (live().length <= 1) { problems.push('That is the only item on the order — it can\'t be removed. To drop the whole order, Janet cancels it.'); continue; }
      L.removed = true;
      steps.push(`Removed ${labelOf(L.old)} × ${L.old.qty}`);
    } else if (act === 'set_quantity') {
      if (qty == null) { problems.push(`Line ${L.n}: give the new quantity.`); continue; }
      const f = foundFor(L.code);
      if (qty > L.qty && f && !f.error && f.stock != null && f.stock < qty - L.qty) { problems.push(`Line ${L.n} (${labelOf(L)}): only ${f.stock} more in stock, so ${qty} in total isn't possible.`); continue; }
      if (qty === L.qty) { problems.push(`Line ${L.n} (${labelOf(L)}) is already quantity ${qty}.`); continue; }
      L.qty = qty; L.changed = true;
      steps.push(`${labelOf(L.old)}: quantity ${L.old.qty} → ${qty}`);
    } else if (act === 'swap' || act === 'add') {
      const f = foundFor(act === 'add' ? ch.code || ch.to_code : ch.to_code);
      if (!f || f.error) { problems.push(f?.error || `${act === 'add' ? 'Add' : 'Swap'}: give the product option code.`); continue; }
      const newQty = qty ?? (act === 'swap' ? L.qty : 1);
      if (!f.price) { problems.push(`${f.name}: no price in the shop — Janet has to quote it.`); continue; }
      if (!f.in_stock || (f.stock != null && f.stock < newQty)) { problems.push(`${f.name} (${f.option}): ${f.in_stock ? `only ${f.stock} in stock` : 'out of stock'}.`); continue; }
      if (act === 'swap') {
        if (String(f.code).toUpperCase() === String(L.code).toUpperCase()) { problems.push(`Line ${L.n} is already ${labelOf(L)}.`); continue; }
        Object.assign(L, { product_id: f.product_id, variant_id: f.variant_id, code: f.code, name: f.name, option: f.option, unit_price: f.price, qty: newQty, changed: true });
        steps.push(`Swapped ${labelOf(L.old)} → ${labelOf(L)}${f.price !== L.old.unit_price ? ` (${ksh(L.old.unit_price)} → ${ksh(f.price)} each)` : ''}`);
      } else {
        work.push({ n: Math.max(0, ...work.map(w => w.n)) + 1, id: null, item_name: '', product_id: f.product_id, variant_id: f.variant_id, code: f.code, name: f.name, option: f.option, qty: newQty, unit_price: f.price, old: null, removed: false, changed: true, added: true });
        steps.push(`Added ${labelOf(f)} × ${newQty} at ${ksh(f.price)}`);
      }
    } else {
      problems.push(`Unknown change "${act}". Use swap, set_quantity, remove or add.`);
    }
  }

  if (address) steps.push(`Delivery address → ${address}`);

  const oldSubtotal = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const subtotal = live().reduce((s, w) => s + w.qty * w.unit_price, 0);
  const oldTotal = oldSubtotal - discount + fee;
  // Re-work the delivery fee only when the order follows the standard rule (so a fee Janet set by hand is left alone)
  const standard = zone && deliveryFee(zone, oldSubtotal, { promoUsed: discount > 0 }) === fee;
  const newFee = subtotal !== oldSubtotal && standard ? deliveryFee(zone, subtotal, { promoUsed: discount > 0 }) : fee;
  const total = subtotal - discount + newFee;
  const cautions = [];
  if (subtotal !== oldSubtotal && !standard) cautions.push(`The delivery fee was left at ${ksh(fee)} (it was set by hand, or the area isn't recorded). Check it.`);
  if (discount > 0 && subtotal !== oldSubtotal) problems.push('This order has a discount or promo code, so a change to the items would change what the discount should be. Janet has to change it in Airtable.');
  if (total !== oldTotal) {
    if (paid) problems.push(`The order is already paid and this would change the total (${ksh(oldTotal)} → ${ksh(total)}). Janet has to sort that out herself.`);
    else if (!approvePriceChange) problems.push(`This would change the order total from ${ksh(oldTotal)} to ${ksh(total)}. Nothing was changed. Only go ahead if Janet's instruction clearly approves the new total — then call again with approve_price_change true.`);
  }
  if (!steps.length && !problems.length) problems.push('Nothing to change.');

  return { ok: !problems.length, problems, steps, cautions, work, oldSubtotal, subtotal, oldFee: fee, fee: newFee, oldTotal, total, address };
}

// "261222-AMINA-SWC-WINE": keep the date and first name, rebuild the product initials and colour
function rebuildItemName(old, productName, colour, fallbackPrefix) {
  const m = String(old || '').match(/^(\d{6}-[A-Z]+)-/);
  const prefix = m ? m[1] : fallbackPrefix;
  const initials = String(productName || '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0]).join('').toUpperCase();
  const col = colour && colour !== 'Standard' ? `-${colour.toUpperCase().replace(/[^A-Z0-9]+/g, '')}` : '';
  return `${prefix}-${initials}${col}`;
}

// ── Writing it to Airtable (after plan() said ok) ─────────────────────────────────────
async function apply(p, rec, { prefix = 'CHANGE' } = {}, d = { airtable }) {
  const orderId = rec.id;
  const itemPrefix = p.work.map(w => String(w.old?.item_name || '').match(/^(\d{6}-[A-Z]+)-/)?.[1]).find(Boolean) || prefix;
  for (const w of p.work) {
    if (w.removed) { await d.airtable.del(T.orderItems, w.id); continue; }
    if (w.added) {
      await d.airtable.create(T.orderItems, {
        Item: rebuildItemName('', w.name, w.option, itemPrefix), Product: [w.product_id], ...(w.variant_id ? { Variant: [w.variant_id] } : {}),
        Quantity: w.qty, 'Unit Price': w.unit_price, Order: [orderId],
      });
      continue;
    }
    if (!w.changed) continue;
    const swapped = w.code !== w.old.code;
    await d.airtable.update(T.orderItems, w.id, {
      Quantity: w.qty,
      ...(swapped ? {
        Product: [w.product_id], Variant: w.variant_id ? [w.variant_id] : [],
        'Unit Price': w.unit_price, Item: rebuildItemName(w.old.item_name, w.name, w.option, itemPrefix),
      } : {}),
    });
  }
  const note = `${stamp()} · Changed on Janet's instruction (via Joy): ${p.steps.join('; ')}.`;
  await d.airtable.update(T.orders, orderId, {
    ...(p.fee !== p.oldFee ? { 'Delivery Fee': p.fee } : {}),
    ...(p.address ? { 'Delivery Address': p.address } : {}),
    Notes: [rec.fields.Notes, note].filter(Boolean).join('\n'),
  });
}

// ── The two tools Joy gets when Janet gives an instruction ────────────────────────────
// ctx: { conv, phone, admin } — admin is only set by #tell
async function findOrder(ref, ctx, d) {
  const useRef = String(ref || ctx.conv?.fields?.['Web Ref'] || '').trim();
  if (!useRef) return { error: 'No order reference. Give the order reference (BB-…) — this chat has no order yet.' };
  const rec = await d.findOrderByRef(useRef);
  if (!rec) return { error: `No order with reference ${useRef}.` };
  const sameChat = (rec.fields.Conversations || []).includes(ctx.conv?.id) || String(ctx.conv?.fields?.['Web Ref'] || '').toUpperCase() === useRef.toUpperCase();
  if (!sameChat) return { error: `Order ${useRef} isn't linked to this chat, so nothing was changed. If Janet meant this order, she should send #tell ${useRef} … instead.` };
  return { rec };
}

const realDeps = () => ({ airtable, shop, findOrderByRef: require('./orders').findOrderByRef });

async function getOrder({ ref }, ctx, d = realDeps()) {
  const f = await findOrder(ref, ctx, d);
  if (f.error) return f;
  return describe(f.rec, await readLines(f.rec, d));
}

async function updateOrder(input, ctx, d = realDeps()) {
  const f = await findOrder(input.ref, ctx, d);
  if (f.error) return { ok: false, problems: [f.error] };
  const rec = f.rec, fl = rec.fields;
  const lines = await readLines(rec, d);
  const changes = input.changes || [];
  const found = await lookUp([
    ...changes.map(c => (c.action === 'add' ? c.code || c.to_code : c.to_code)),
    ...changes.filter(c => c.action === 'set_quantity').map(c => lines.find(l => l.n === Number(c.line))?.code),
  ], d);
  const p = plan({
    lines, changes, found, zone: zoneOf(rec), fee: Number(fl['Delivery Fee']) || 0, discount: Number(fl.Discount) || 0,
    status: fl.Status || 'Pending', paid: /^paid$/i.test(fl['Payment Status'] || ''),
    approvePriceChange: input.approve_price_change === true, address: String(input.delivery_address || '').trim() || null,
  });
  if (!p.ok) return { ok: false, ref: fl['Web Ref'], problems: p.problems, note: 'Nothing was changed. Do not tell the customer anything was updated.' };
  await apply(p, rec, { prefix: `${stamp().slice(2, 10).replace(/-/g, '')}-${String(ctx.profileName || ctx.conv?.fields?.Name || 'CUSTOMER').trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z]/g, '') || 'CUSTOMER'}` }, d);
  const out = {
    ok: true, ref: fl['Web Ref'], changes: p.steps, cautions: p.cautions,
    lines: p.work.filter(w => !w.removed).map(w => ({ product: w.name, option: w.option, qty: w.qty, unit_price: w.unit_price, line_total: w.qty * w.unit_price })),
    subtotal: p.subtotal, delivery_fee: p.fee, discount: Number(fl.Discount) || 0, total: p.total,
    total_before: p.oldTotal, delivery_address: p.address || fl['Delivery Address'] || null,
    note: 'The order in Airtable is updated. Tell the customer exactly this — repeat these figures, add nothing.',
  };
  ctx.admin?.log?.push(`Order ${fl['Web Ref']}: ${p.steps.join('; ')}. Total ${ksh(p.total)}${p.total !== p.oldTotal ? ` (was ${ksh(p.oldTotal)})` : ' (unchanged)'}.${p.cautions.length ? ` ⚠️ ${p.cautions.join(' ')}` : ''}`);
  return out;
}

module.exports = { plan, describe, readLines, lookUp, apply, getOrder, updateOrder, rebuildItemName, zoneOf };
