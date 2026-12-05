// Shop grid ordering — keeps cards of the same style apart.
//
// With one card per colour, a bag in five colours would otherwise sit in a row of five.
// spaceOutStyles() re-orders a list (after any sort) so that:
//   • HARD RULE: two cards of the same style are never next to each other, unless that
//     style is all that's left to place (e.g. a page showing a single style).
//   • BEST EFFORT: same-style cards sit at least `targetGap` positions apart. The grid is
//     2 columns on mobile and 4 on desktop, so 5 apart means they don't touch sideways
//     or directly above/below on either layout. On small lists with few styles the gap
//     shrinks step by step (5 → 4 → 3 → 2).
// It always takes the earliest card that qualifies, so the incoming order (price sort,
// curated order, category mix) is disturbed as little as possible.
//
// Works in the browser (window.spaceOutStyles) and in Node (require) for the test script.
(function (root) {
  function styleKey(card) { return card.style_key || card.id; }

  function spaceOutStyles(list, targetGap) {
    targetGap = targetGap || 5;
    if (!Array.isArray(list) || list.length < 3) return list;

    const counts = new Map();
    list.forEach(c => counts.set(styleKey(c), (counts.get(styleKey(c)) || 0) + 1));
    if (counts.size === list.length) return list; // every card is a different style

    const remaining = list.slice();
    const out = [];
    const lastPos = new Map(); // style → index it was last placed at

    while (remaining.length) {
      const n = remaining.length;
      const prev = out.length ? styleKey(out[out.length - 1]) : null;
      let pick = -1;

      // A style holding more than half of what's left must go now, or two of its cards
      // would be forced together later. (Checking this every step is what guarantees
      // the hard rule whenever an arrangement exists at all.)
      let urgent = null;
      counts.forEach((c, k) => { if (c * 2 > n) urgent = k; });
      if (urgent !== null && urgent !== prev) {
        pick = remaining.findIndex(c => styleKey(c) === urgent);
      }

      // Otherwise: earliest card whose style is far enough from its last appearance
      for (let gap = targetGap; gap >= 2 && pick === -1; gap--) {
        pick = remaining.findIndex(c => {
          const last = lastPos.get(styleKey(c));
          return last === undefined || out.length - last >= gap;
        });
      }
      if (pick === -1) pick = 0; // only the previous card's style is left

      const card = remaining.splice(pick, 1)[0];
      const key = styleKey(card);
      lastPos.set(key, out.length);
      counts.set(key, counts.get(key) - 1);
      if (!counts.get(key)) counts.delete(key);
      out.push(card);
    }
    return out;
  }

  // ── DEFAULT ("Featured") ORDER ──
  // mixShopGrid() shuffles the list, then keeps swapping cards while that lowers the amount
  // of "sameness" between neighbours: same style, same product type (e.g. two backpacks),
  // both out of stock, same badge, same sub-category / category. Neighbours are cards 1
  // apart (side by side) and 2 or 4 apart (above/below on the 2- and 4-column grids).
  // A page made of one type (e.g. Backpacks) can only be mixed on the other traits.
  // `seed` fixes the order, so it doesn't jump around when a shopper goes back to the grid.
  const NEAR = [[1, 1], [2, 0.5], [3, 0.15], [4, 0.4]]; // [distance, weight]
  const TYPE_ALIASES = { 'serums-essences': 'serums', 'face-moisturisers': 'moisturisers' };

  function traits(c) {
    const badges = Array.isArray(c.badges) ? c.badges : [];
    const soldOut = !!(c.sold_out || (c.total_stock_quantity <= 0 && !!c.price && !badges.includes('Coming Soon')));
    const type = c.sec_slug || c.sub_slug || c.cat_slug || '';
    return {
      card: c,
      style: styleKey(c),
      type: TYPE_ALIASES[type] || type,
      sub: c.sub_slug || '',
      cat: c.cat_slug || '',
      soldOut,
      badges: soldOut ? [] : badges, // a sold-out card only shows "Out of Stock"
    };
  }

  function sameness(a, b) {
    let s = 0;
    if (a.style === b.style) s += 1000;
    if (a.soldOut && b.soldOut) s += 150;
    if (a.type && a.type === b.type) s += 100;
    if (a.badges.some(x => b.badges.indexOf(x) !== -1)) s += 25;
    if (a.sub && a.sub === b.sub) s += 8;
    if (a.cat && a.cat === b.cat) s += 3;
    return s;
  }

  // Extra weight for the two things that must not touch: same product type, both sold out
  function sideBySide(a, b) {
    return (a.type && a.type === b.type ? 400 : 0) + (a.soldOut && b.soldOut ? 600 : 0);
  }

  function seededRandom(seed) { // mulberry32
    let t = seed >>> 0;
    return function () {
      t = (t + 0x6D2B79F5) >>> 0;
      let r = Math.imul(t ^ (t >>> 15), t | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function mixShopGrid(list, seed) {
    if (!Array.isArray(list) || list.length < 3) return list;
    const random = seededRandom(seed === undefined ? Math.floor(Math.random() * 4294967296) : seed);
    const a = list.map(traits);
    const n = a.length;
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }

    function costAt(i) {
      let c = 0;
      for (const [d, w] of NEAR) {
        if (i - d >= 0) c += w * sameness(a[i], a[i - d]) + (d === 1 ? sideBySide(a[i], a[i - d]) : 0);
        if (i + d < n) c += w * sameness(a[i], a[i + d]) + (d === 1 ? sideBySide(a[i], a[i + d]) : 0);
      }
      return c;
    }

    for (let k = 0; k < n * 300; k++) {
      const i = Math.floor(random() * n);
      const j = Math.floor(random() * n);
      if (i === j) continue;
      const before = costAt(i) + costAt(j);
      [a[i], a[j]] = [a[j], a[i]];
      if (costAt(i) + costAt(j) >= before) [a[i], a[j]] = [a[j], a[i]]; // no better: undo
    }

    const out = a.map(t => t.card);
    // Safety net for the hard rule on small pages dominated by one style
    return a.some((t, i) => i && a[i - 1].style === t.style) ? spaceOutStyles(out) : out;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { spaceOutStyles, mixShopGrid };
  else { root.spaceOutStyles = spaceOutStyles; root.mixShopGrid = mixShopGrid; }
})(typeof window !== 'undefined' ? window : this);
