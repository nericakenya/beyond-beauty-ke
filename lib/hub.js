// Control Hub summary: turns raw Airtable records (Orders, Order Items, Customers, Stock Items)
// into the numbers the Control Hub page shows. Pure functions, no network. See routes/hub.js.
//
// Rules (match the page's original snapshot, checked against Jul–Nov 2026):
//   - A sale is a Paid order that is not Cancelled/Returned, grouped by Order Date month.
//   - Sales = the order Subtotal (items, excluding delivery). Delivery fees and Rider Cost are separate.
//   - A product row on the stock grid is one Stock Items "Product Name" (colours of unlisted
//     products like clutches stay separate rows, as before).

const FROM_MONTH = '2026-07'; // the hub starts with the July 2026 shipment

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);

const isSale = (f) => f['Order Date'] && f['Payment Status'] === 'Paid' && f.Status !== 'Cancelled' && f.Status !== 'Returned';

function monthKeys(fromKey, toKey) {
  const out = [];
  let [y, m] = fromKey.split('-').map(Number);
  const [ty, tm] = toKey.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

function summariseOrders(orders, today) {
  const toKey = today.slice(0, 7);
  const byMonth = new Map(monthKeys(FROM_MONTH, toKey).map(k => [k, { key: k, m: MONTHS[Number(k.slice(5)) - 1], n: 0, s: 0, f: 0, r: 0 }]));
  const saleIds = new Set();
  const pending = [];
  for (const o of orders) {
    const f = o.fields;
    if (isSale(f)) {
      const row = byMonth.get(f['Order Date'].slice(0, 7));
      if (!row) continue; // before the hub's start month
      saleIds.add(o.id);
      row.n++; row.s += num(f.Subtotal); row.f += num(f['Delivery Fee']); row.r += num(f['Rider Cost']);
    } else if (f['Web Ref'] && f['Payment Status'] !== 'Paid' && f.Status !== 'Cancelled' && f.Status !== 'Returned') {
      pending.push({ ref: f['Web Ref'], total: num(f.Total) });
    }
  }
  return { months: [...byMonth.values()], saleIds, pending };
}

// Month to date vs the same days of last month (like for like: 1..today's day-of-month in both).
// Null when last month is before the hub's start month.
function daysIn(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function summariseMtd(orders, today) {
  const [y, m, d] = today.split('-').map(Number);
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  const curKey = today.slice(0, 7), prevKey = `${py}-${String(pm).padStart(2, '0')}`;
  if (prevKey < FROM_MONTH) return null;
  const prevDay = Math.min(d, daysIn(py, pm)); // 31 Mar vs February: compare to the end of February
  const cur = { n: 0, s: 0, f: 0, r: 0 }, prev = { n: 0, s: 0, f: 0, r: 0 };
  for (const o of orders) {
    const f = o.fields;
    if (!isSale(f)) continue;
    const k = f['Order Date'].slice(0, 7), day = Number(f['Order Date'].slice(8, 10));
    const t = k === curKey && day <= d ? cur : (k === prevKey && day <= prevDay ? prev : null);
    if (!t) continue;
    t.n++; t.s += num(f.Subtotal); t.f += num(f['Delivery Fee']); t.r += num(f['Rider Cost']);
  }
  return { curKey, prevKey, day: d, prevDay, cur, prev };
}

// Orders -> units/value by category, using each order line's variant -> Stock Item category.
function summariseCategories(items, saleIds, categoryByVariant) {
  const cats = new Map();
  let units = 0;
  for (const it of items) {
    const f = it.fields;
    const orderId = (f.Order || [])[0];
    if (!orderId || !saleIds.has(orderId)) continue;
    const q = num(f.Quantity); // same basis as Sales: returned lines stay in until the order itself is marked Returned
    if (q <= 0) continue;
    const cat = categoryByVariant.get((f.Variant || [])[0]) || 'Other';
    const c = cats.get(cat) || { name: cat, units: 0, value: 0 };
    c.units += q; c.value += num(f.Subtotal);
    cats.set(cat, c); units += q;
  }
  return { units, categories: [...cats.values()].sort((a, b) => b.value - a.value) };
}

// Strip the emoji/explanation off "🔴 Clear now — markdown/bundle" -> "Clear now".
function actionName(raw) {
  const s = String(raw || '').replace(/^[^A-Za-z]+/, '').split(/\s+[—-]\s+/)[0].trim();
  return s.replace(/^On track$/i, 'Hold').replace(/^Out of stock$/i, 'Out of stock');
}
const SEVERITY = { 'Clear now': 4, Investigate: 3, Winner: 2, Hold: 1 };
const FLAG = { 'Clear now': 'r', Investigate: 'a', Winner: 'g', Hold: 'g', 'Out of stock': 'g' };

function stockGrid(stockItems) {
  const groups = new Map();
  for (const r of stockItems) {
    const f = r.fields;
    const name = f['Product Name'] || f['Product name (website)'] || f.SKU;
    if (!name) continue;
    const g = groups.get(name) || { name, sku: f['Style Code'] || '', cat: f.Category || 'Other', onhand: 0, sold: 0, val: 0, weekly: 0, acts: [] };
    const oh = num(f['Stock on hand']);
    g.onhand += oh; g.sold += num(f['Units sold']); g.val += num(f['Stock value (KES)']); g.weekly += num(f['Avg weekly sales']);
    if (oh > 0) g.acts.push(actionName(f['Recommended action']));
    groups.set(name, g);
  }
  return [...groups.values()].map(g => {
    let action = 'Out of stock';
    if (g.onhand > 0) action = g.acts.sort((a, b) => (SEVERITY[b] || 0) - (SEVERITY[a] || 0))[0] || 'Hold';
    const total = g.onhand + g.sold;
    return {
      name: g.name, sku: g.sku, cat: g.cat, onhand: g.onhand, sold: g.sold,
      strp: total > 0 ? Math.round(g.sold / total * 1000) / 1000 : 0,
      wos: g.onhand > 0 && g.weekly > 0 ? Math.round(g.onhand / g.weekly) : null,
      val: Math.round(g.val), action, flag: FLAG[action] || 'g',
    };
  }).sort((a, b) => b.val - a.val || b.onhand - a.onhand);
}

function summariseCustomers(customers, saleIds) {
  let repeat = 0;
  for (const c of customers) {
    const n = (c.fields.Orders || []).filter(id => saleIds.has(id)).length;
    if (n > 1) repeat++;
  }
  return { total: customers.length, repeat };
}

// today: 'YYYY-MM-DD' (Nairobi date). Returns the JSON the page renders.
function buildHub({ orders, items, customers, stockItems, expenses = [], today }) {
  const o = summariseOrders(orders, today);
  const categoryByVariant = new Map();
  for (const s of stockItems) for (const v of (s.fields.Variant || [])) categoryByVariant.set(v, s.fields.Category || 'Other');
  const cat = summariseCategories(items, o.saleIds, categoryByVariant);
  const sold = items.filter(i => o.saleIds.has((i.fields.Order || [])[0]));
  return {
    asOf: today,
    variants: stockItems.length,
    lines: { total: sold.length, costed: sold.filter(i => num(i.fields['Unit WAC']) > 0).length }, // order lines with a product cost
    expenses: { count: expenses.length, total: expenses.reduce((a, e) => a + num(e.fields.Amount), 0) },
    months: o.months,
    mtd: summariseMtd(orders, today),
    pending: o.pending,
    unitsSold: cat.units,
    categories: cat.categories,
    customers: summariseCustomers(customers, o.saleIds),
    grid: stockGrid(stockItems),
  };
}

module.exports = { buildHub, summariseMtd, summariseOrders, summariseCategories, stockGrid, summariseCustomers, actionName, monthKeys };
