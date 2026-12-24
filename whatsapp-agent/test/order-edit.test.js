// Run with: npm test   (no network, no keys needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, updateOrder, getOrder, rebuildItemName, zoneOf } = require('../src/order-edit');
const { TOOLS, TELL_TOOLS, runTool } = require('../src/tools');

// Amina's order: one Wine clutch at 3,000 + Nairobi delivery 350
const wine = { n: 1, id: 'recItem1', item_name: '261222-AMINA-SWC-WINE', product_id: 'recProd1', variant_id: 'recVarWine', code: 'CLT-013-WINE', name: 'Snake-Wrapped Clutch', option: 'Wine', qty: 1, unit_price: 3000 };
const snake = { code: 'CLT-013-SNPR', product_id: 'recProd1', variant_id: 'recVarSnake', name: 'Snake-Wrapped Clutch', option: 'Snake Print', price: 3000, in_stock: true, stock: 2 };
const base = { lines: [wine], zone: 'nairobi', fee: 350, discount: 0, status: 'Pending', paid: false };
const swap = (extra = {}) => plan({ ...base, changes: [{ action: 'swap', line: 1, to_code: 'CLT-013-SNPR' }], found: { 'CLT-013-SNPR': snake }, ...extra });

test('swapping to another colour at the same price is allowed and keeps the total', () => {
  const p = swap();
  assert.equal(p.ok, true);
  assert.equal(p.total, 3350);
  assert.equal(p.oldTotal, 3350);
  assert.deepEqual(p.steps, ['Swapped Snake-Wrapped Clutch (Wine) → Snake-Wrapped Clutch (Snake Print)']);
  assert.equal(p.work[0].variant_id, 'recVarSnake');
});

test('a swap that changes the total is refused unless Janet approved it, and never on a paid order', () => {
  const dearer = { 'CLT-013-SNPR': { ...snake, price: 3400 } };
  const refused = swap({ found: dearer });
  assert.equal(refused.ok, false);
  assert.match(refused.problems[0], /KSh 3,350 to KSh 3,750/);
  assert.equal(swap({ found: dearer, approvePriceChange: true }).ok, true);
  const paid = swap({ found: dearer, approvePriceChange: true, paid: true });
  assert.equal(paid.ok, false);
  assert.match(paid.problems[0], /already paid/);
  assert.equal(swap({ paid: true }).ok, true); // same total on a paid order is fine
});

test('out of stock, too few in stock and unknown codes are refused', () => {
  assert.match(swap({ found: { 'CLT-013-SNPR': { ...snake, in_stock: false, stock: 0 } } }).problems[0], /out of stock/);
  assert.match(plan({ ...base, lines: [{ ...wine, qty: 3 }], changes: [{ action: 'swap', line: 1, to_code: 'CLT-013-SNPR' }], found: { 'CLT-013-SNPR': snake } }).problems[0], /only 2 in stock/);
  assert.match(swap({ found: { 'CLT-013-SNPR': { error: 'No product option found for code CLT-013-SNPR.' } } }).problems[0], /No product option found/);
  assert.match(plan({ ...base, changes: [{ action: 'swap', line: 5, to_code: 'X' }] }).problems[0], /no line 5/);
});

test('only Pending orders can be edited, and orders with a discount are left to Janet', () => {
  assert.match(swap({ status: 'Delivered' }).problems[0], /Delivered/);
  const withPromo = plan({ ...base, discount: 300, changes: [{ action: 'set_quantity', line: 1, qty: 2 }], found: { 'CLT-013-WINE': { ...snake, code: 'CLT-013-WINE', stock: 5 } }, approvePriceChange: true });
  assert.equal(withPromo.ok, false);
  assert.match(withPromo.problems.join(' '), /discount or promo/);
});

test('removing an item re-works the free-delivery fee, and the last item cannot be removed', () => {
  const two = [{ ...wine, unit_price: 5000 }, { ...wine, n: 2, id: 'recItem2', code: 'EAR-001', name: 'Hoops', option: 'Gold', unit_price: 3000 }];
  const free = { ...base, lines: two, fee: 0 };            // 8,000 in Nairobi: free delivery
  const p = plan({ ...free, changes: [{ action: 'remove', line: 2 }], approvePriceChange: true });
  assert.equal(p.ok, true);
  assert.equal(p.subtotal, 5000);
  assert.equal(p.fee, 350);                                // under KSh 7,500 now
  assert.equal(p.total, 5350);
  assert.equal(plan({ ...free, changes: [{ action: 'remove', line: 2 }] }).ok, false); // total changes: needs approval
  assert.match(plan({ ...base, changes: [{ action: 'remove', line: 1 }] }).problems[0], /only item/);
});

test('a delivery fee Janet set by hand is left alone, with a warning', () => {
  const p = plan({ ...base, fee: 450, changes: [{ action: 'set_quantity', line: 1, qty: 2 }], found: { 'CLT-013-WINE': { ...snake, code: 'CLT-013-WINE', stock: 5 } }, approvePriceChange: true });
  assert.equal(p.ok, true);
  assert.equal(p.fee, 450);
  assert.match(p.cautions[0], /delivery fee was left at KSh 450/);
});

test('quantity and add: stock is checked, an added item takes the next line number', () => {
  const stockOf = n => ({ 'CLT-013-WINE': { ...snake, code: 'CLT-013-WINE', stock: n } });
  assert.match(plan({ ...base, changes: [{ action: 'set_quantity', line: 1, qty: 4 }], found: stockOf(2), approvePriceChange: true }).problems[0], /only 2 more/);
  const add = plan({ ...base, changes: [{ action: 'add', code: 'CLT-013-SNPR', qty: 1 }], found: { 'CLT-013-SNPR': snake }, approvePriceChange: true });
  assert.equal(add.ok, true);
  assert.equal(add.work[1].n, 2);
  assert.equal(add.total, 6350);
});

test('an address-only change is fine and nothing to change is reported', () => {
  const addr = plan({ ...base, changes: [], address: 'Karen, Ndege Rd' });
  assert.equal(addr.ok, true);
  assert.equal(addr.total, 3350);
  assert.match(plan({ ...base, changes: [] }).problems[0], /Nothing to change/);
});

test('item names keep the date and first name; the area comes from the order Notes', () => {
  assert.equal(rebuildItemName('261222-AMINA-SWC-WINE', 'Snake-Wrapped Clutch', 'Snake Print', 'X'), '261222-AMINA-SWC-SNAKEPRINT');
  assert.equal(rebuildItemName('', 'Hoops', 'Gold', '261222-AMINA'), '261222-AMINA-H-GOLD');
  assert.equal(zoneOf({ fields: { Notes: 'Placed 2026-12-22 08:58 via WhatsApp (Joy, agent). Area: Greater Nairobi; payment on delivery.' } }), 'metro');
});

// ── The tool against a fake Airtable ──────────────────────────────────────────────────
function fakes({ status = 'Pending', payment = 'Pending', conversations = ['recConv1'] } = {}) {
  const writes = [];
  const order = { id: 'recOrder1', fields: { 'Web Ref': 'BB-WTEST123', Status: status, 'Payment Status': payment, 'Delivery Fee': 350, Notes: 'Placed. Area: Nairobi; payment on delivery.', 'Order Items': ['recItem1'], Conversations: conversations } };
  const d = {
    findOrderByRef: async ref => (ref.toUpperCase() === 'BB-WTEST123' ? order : null),
    airtable: {
      get: async (table, id) => (id === 'recItem1'
        ? { id, fields: { Item: wine.item_name, Product: ['recProd1'], Variant: ['recVarWine'], Quantity: 1, 'Unit Price': 3000 } }
        : { id, fields: { SKU: 'CLT-013-WINE' } }),
      update: async (table, id, fields) => { writes.push(['update', id, fields]); },
      create: async (table, fields) => { writes.push(['create', fields]); return { id: 'recNew' }; },
      del: async (table, id) => { writes.push(['del', id]); },
    },
    shop: {
      product: async () => ({ name: 'Snake-Wrapped Clutch', options: [{ code: 'CLT-013-WINE', option: 'Wine' }, { code: 'CLT-013-SNPR', option: 'Snake Print' }] }),
      resolveCode: async code => (code.toUpperCase() === 'CLT-013-SNPR' ? { product: { id: 'recProd1', name: 'Snake-Wrapped Clutch', price: 3000 }, variant: { id: 'recVarSnake', sku: 'CLT-013-SNPR', colour: 'Snake Print', stock_quantity: 2 } } : null),
      priceOf: (p, v) => ({ price: p.price }),
      stockOf: (p, v) => ({ in_stock: v.stock_quantity > 0, qty: v.stock_quantity }),
      variantLabel: v => v.colour,
    },
  };
  return { d, writes, ctx: { conv: { id: 'recConv1', fields: { 'Web Ref': 'BB-WTEST123', Name: 'Amina Test' } }, admin: { log: [] } } };
}

test('update_order swaps the variant, renames the item, notes the change and reports the figures', async () => {
  const { d, writes, ctx } = fakes();
  const out = await updateOrder({ changes: [{ action: 'swap', line: 1, to_code: 'CLT-013-SNPR' }] }, ctx, d);
  assert.equal(out.ok, true);
  assert.equal(out.total, 3350);
  const item = writes.find(w => w[0] === 'update' && w[1] === 'recItem1');
  assert.deepEqual(item[2].Variant, ['recVarSnake']);
  assert.equal(item[2].Item, '261222-AMINA-SWC-SNAKEPRINT');
  const orderWrite = writes.find(w => w[1] === 'recOrder1');
  assert.match(orderWrite[2].Notes, /Changed on Janet's instruction \(via Joy\): Swapped Snake-Wrapped Clutch \(Wine\)/);
  assert.equal(orderWrite[2]['Delivery Fee'], undefined);   // fee unchanged: not rewritten
  assert.match(ctx.admin.log[0], /BB-WTEST123.*Total KSh 3,350 \(unchanged\)/);
});

test('update_order writes nothing when refused', async () => {
  const delivered = fakes({ status: 'Delivered' });
  const out = await updateOrder({ changes: [{ action: 'swap', line: 1, to_code: 'CLT-013-SNPR' }] }, delivered.ctx, delivered.d);
  assert.equal(out.ok, false);
  assert.equal(delivered.writes.length, 0);
  const elsewhere = fakes({ conversations: ['recSomeoneElse'] });
  elsewhere.ctx.conv.fields['Web Ref'] = 'BB-OTHER';
  const refused = await updateOrder({ ref: 'BB-WTEST123', changes: [{ action: 'swap', line: 1, to_code: 'CLT-013-SNPR' }] }, elsewhere.ctx, elsewhere.d);
  assert.match(refused.problems[0], /isn't linked to this chat/);
  assert.equal(elsewhere.writes.length, 0);
});

test('get_order lists numbered lines', async () => {
  const { d, ctx } = fakes();
  const o = await getOrder({}, ctx, d);
  assert.equal(o.editable, true);
  assert.deepEqual(o.lines[0], { line: 1, product: 'Snake-Wrapped Clutch', option: 'Wine', code: 'CLT-013-WINE', qty: 1, unit_price: 3000, line_total: 3000 });
  assert.equal(o.total, 3350);
});

test('the order tools are only for Janet\'s instructions', async () => {
  assert.equal(TOOLS.some(t => /order$/.test(t.name) && t.name !== 'create_order'), false);
  const names = TELL_TOOLS.map(t => t.name);
  assert.ok(names.includes('update_order') && names.includes('get_order'));
  assert.ok(!names.includes('handoff_to_human') && !names.includes('react'));
  const out = await runTool('update_order', { changes: [] }, { conv: { id: 'x', fields: {} } });
  assert.match(out.error, /only available when Janet gives an instruction/);
});
