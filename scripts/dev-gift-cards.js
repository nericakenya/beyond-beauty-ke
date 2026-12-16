// Local QA server: the whole site with gift cards ON and an in-memory store seeded with sample cards.
// Nothing is written to Airtable. node scripts/dev-gift-cards.js [port]   (prints the sample codes)
process.env.GIFT_CARDS_ENABLED = '1';
process.env.GIFT_CARDS_STORE = 'memory';
process.env.PORT = process.argv[2] || '3917';
require('dotenv').config();
const { getService } = require('../lib/gift-cards');
(async () => {
  const svc = getService();
  const mk = async (amount, to, from) => {
    const r = await svc.createRequest({ design: 'celebrate', amount, to, from, message: 'Happy birthday! Treat yourself to something beautiful.', phone: '0712345678' });
    return (await svc.issueCard(r.id, { mpesaCode: 'DEV' + Math.random().toString(36).slice(2, 9).toUpperCase(), who: 'dev' })).card;
  };
  const a = await mk(5000, 'Wanjiru', 'Janet'), b = await mk(1000, 'Amina', 'Janet');
  console.log('SAMPLE_CODES', JSON.stringify({ five_thousand: a.code, one_thousand: b.code }));
  require('../server.js');
})();
