// The one service instance the routes share. Airtable in production; memory only when asked for explicitly
// (GIFT_CARDS_STORE=memory), so a missing setting can never quietly lose cards on a restart.
const { createService } = require('./service');
let svc = null;
function getService() {
  if (svc) return svc;
  const store = process.env.GIFT_CARDS_STORE === 'memory' ? require('./store-memory')() : require('./store-airtable')();
  svc = createService(store);
  return svc;
}
module.exports = { getService, _set: (s) => { svc = s; } };
