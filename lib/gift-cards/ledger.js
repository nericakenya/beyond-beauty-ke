// The balance is never a stored number: it is worked out from ledger rows.
//
// Row: { id, cardId, type, amount, orderRef, note, who, at }   (at = ISO time, id breaks ties)
//   issue    +amount  to the balance (positive)
//   spend    -amount  from the balance; closes the hold for that order (positive amount stored)
//   adjust   ±amount  to the balance (signed, with a note)
//   expire   -amount  the remaining balance when the card expires (positive amount stored)
//   void     -amount  the remaining balance when the card is voided (positive amount stored)
//   hold     reserves `amount` for an order (does not change the balance)
//   release  gives a hold back (positive amount stored); also written for the unused part of a hold
//
// balance   = issues + adjusts − spends − expires − voids
// held      = open holds that have not been released, spent or timed out
// available = balance − held
const order = (rows) => rows.slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function balanceOf(rows) {
  let b = 0;
  for (const r of rows) {
    if (r.type === 'issue') b += r.amount;
    else if (r.type === 'adjust') b += r.amount;
    else if (r.type === 'spend' || r.type === 'expire' || r.type === 'void') b -= r.amount;
  }
  return b;
}

// Open holds per order reference: [{ orderRef, amount, at }]. A hold older than holdMs counts as released.
function openHolds(rows, now, holdMs) {
  const open = new Map();
  for (const r of order(rows)) {
    if (!r.orderRef) continue;
    if (r.type === 'hold') open.set(r.orderRef, { orderRef: r.orderRef, amount: r.amount, at: r.at });
    else if (r.type === 'release' || r.type === 'spend') open.delete(r.orderRef);
  }
  return [...open.values()].filter((h) => now - new Date(h.at).getTime() <= holdMs);
}

const heldOf = (rows, now, holdMs) => openHolds(rows, now, holdMs).reduce((s, h) => s + h.amount, 0);
const availableOf = (rows, now, holdMs) => Math.max(0, balanceOf(rows) - heldOf(rows, now, holdMs));

// Replay in order and report the first hold that the balance could not cover at its turn.
// Used after writing a hold: if two requests raced, the later one in this order loses.
function holdIsCovered(rows, holdRowId, now, holdMs) {
  const sorted = order(rows);
  const open = new Map();
  let balance = 0;
  for (const r of sorted) {
    if (r.id === holdRowId) {
      let held = 0;
      open.forEach((h) => { if (new Date(r.at).getTime() - new Date(h.at).getTime() <= holdMs) held += h.amount; });
      return balance - held >= r.amount;
    }
    if (r.type === 'issue' || r.type === 'adjust') balance += r.amount;
    else if (r.type === 'spend') { balance -= r.amount; open.delete(r.orderRef); }
    else if (r.type === 'expire' || r.type === 'void') balance -= r.amount;
    else if (r.type === 'hold') open.set(r.orderRef, r);
    else if (r.type === 'release') open.delete(r.orderRef);
  }
  return false;
}

// Status shown to people. Pre-issue states and void/cancelled are stored on the card; the rest follow the ledger.
function statusOf(card, rows, now) {
  if (['Requested', 'Awaiting payment', 'Cancelled', 'Void'].includes(card.status)) return card.status;
  const balance = balanceOf(rows);
  if (card.status === 'Expired') return 'Expired';
  if (card.expiresAt && now > new Date(card.expiresAt).getTime() && balance > 0) return 'Expired';
  if (balance <= 0) return 'Used';
  return balance < card.faceValue ? 'Part used' : 'Issued';
}

module.exports = { order, balanceOf, openHolds, heldOf, availableOf, holdIsCovered, statusOf };
