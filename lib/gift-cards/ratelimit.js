// Failed-attempt limiter for code checks: N failures per window per key (device and IP are separate keys),
// plus a short delay after each failure so guessing stays slow even under the limit.
// In memory: fine for one server process; a restart clears it.
function createLimiter({ max = 5, windowMs = 10 * 60 * 1000, delayMs = 400, now = () => Date.now() } = {}) {
  const fails = new Map(); // key -> [timestamps]
  const recent = (key) => { const t = now(); const l = (fails.get(key) || []).filter((x) => t - x < windowMs); if (l.length) fails.set(key, l); else fails.delete(key); return l; };
  return {
    blocked: (...keys) => keys.filter(Boolean).some((k) => recent(k).length >= max),
    fail: (...keys) => keys.filter(Boolean).forEach((k) => { const l = recent(k); l.push(now()); fails.set(k, l); }),
    delay: () => new Promise((r) => setTimeout(r, delayMs)),
    // keep memory bounded
    sweep: () => { for (const k of [...fails.keys()]) recent(k); },
  };
}
module.exports = { createLimiter };
