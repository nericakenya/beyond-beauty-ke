/**
 * Beyond Beauty — delivery fees and free-delivery thresholds (single source of truth).
 *
 * Read by the browser (bag, Buy the Look sheet, checkout) and by Node (routes/orders.js).
 * To change a fee or threshold, change it here only.
 *
 * Zones: 'nairobi', 'metro' (Greater Nairobi), 'outside' (rest of Kenya, never free).
 * The product page and bag do not know the shopper's zone yet, so they use DEFAULT_ZONE
 * (Nairobi) and say "free Nairobi delivery".
 *
 * Keep whatsapp-agent/src/config.js (business.delivery) in step: it is deployed separately.
 */
(function (root) {
  const FEES = { nairobi: 350, metro: 450, outside: 500 };
  const FREE_FROM = { nairobi: 7500, metro: 10500, outside: null }; // null = never free
  const DEFAULT_ZONE = 'nairobi';

  function freeFrom(zone) {
    const z = zone || DEFAULT_ZONE;
    return Object.prototype.hasOwnProperty.call(FREE_FROM, z) ? FREE_FROM[z] : null;
  }

  // Delivery fee for a subtotal; an empty bag pays nothing.
  function fee(subtotal, zone) {
    const z = zone || DEFAULT_ZONE;
    if (!subtotal) return 0;
    const from = freeFrom(z);
    return from != null && subtotal >= from ? 0 : FEES[z];
  }

  // How far a subtotal is from free delivery: { threshold, remaining, qualifies, percent }.
  // threshold is null where delivery is never free.
  function progress(subtotal, zone) {
    const threshold = freeFrom(zone);
    if (threshold == null) return { threshold: null, remaining: null, qualifies: false, percent: 0 };
    const qualifies = subtotal >= threshold;
    return {
      threshold,
      remaining: qualifies ? 0 : threshold - subtotal,
      qualifies,
      percent: Math.max(0, Math.min(100, Math.round((subtotal / threshold) * 100))),
    };
  }

  const api = { FEES, FREE_FROM, DEFAULT_ZONE, freeFrom, fee, progress };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BBDelivery = api;
})(typeof window !== 'undefined' ? window : this);
