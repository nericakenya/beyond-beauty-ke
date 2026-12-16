// Gift card settings in one place. Everything here can be changed without touching code that uses it.
// Designs are swappable: replace `image` (a path under /public) and nothing else has to change.
const env = (n, d) => (process.env[n] === undefined || process.env[n] === '' ? d : process.env[n]);

module.exports = {
  // Master switch. Off by default so the feature can be merged and deployed dark.
  enabled: () => /^(1|true|on|yes)$/i.test(env('GIFT_CARDS_ENABLED', '')),
  minAmount: 1000,
  maxAmount: 50000,
  step: 100,
  quickPicks: [1000, 2000, 3000, 5000, 10000, 20000],
  validityMonths: 12,
  holdHours: Number(env('GIFT_CARD_HOLD_HOURS', 48)),
  messageMax: 140,
  nameMax: 40,
  whatsappNumber: env('GIFT_CARD_WHATSAPP', '254114481515'),
  // The till shown in the sales team's saved replies. Never hard-code it in copy.
  till: { number: env('GIFT_CARD_TILL', '3481515'), name: env('GIFT_CARD_TILL_NAME', 'Urembo Luxe Ventures') },
  designs: {
    signature: { name: 'Signature', blurb: 'Everyday', image: '/images/gift-cards/signature.svg', accent: '#b5853a', amount: '#6f5016', text: '#0e0e0e' },
    festive:   { name: 'Festive',   blurb: 'Christmas', image: '/images/gift-cards/festive.svg',   accent: '#c9a96e', amount: '#ecd9a8', text: '#ffffff' },
    celebrate: { name: 'Celebrate', blurb: 'Birthdays and milestones', image: '/images/gift-cards/celebrate.svg', accent: '#b5853a', amount: '#6f5016', text: '#0e0e0e' },
  },
  // Promotion placements: every placement reads its words and artwork from here (artwork is V1 and will change).
  promos: {
    link: '/gift-cards',
    home_tile:     { label: 'GIFT CARDS', image: '/images/gift-cards/promo-fan.svg', name: 'Gift cards, give the gift of choice' },
    shop_banner:   { eyebrow: 'Gift cards', title: 'Give the gift of choice', text: 'From KSh 1,000. Delivered on WhatsApp.', cta: 'Send a gift card', image: '/images/gift-cards/promo-banner.svg', name: 'Gift cards, give the gift of choice' },
    shop_strip:    { title: 'Give the gift of choice', text: 'Gift cards from KSh 1,000', image: '/images/gift-cards/promo-fan.svg', name: 'Gift cards, give the gift of choice' },
    shop_item:     { name: 'Beyond Beauty Gift Card', price: 'From KSh 1,000', image: '/images/gift-cards/promo-card.svg', label: 'Beyond Beauty Gift Card, from KSh 1,000' },
    product_strip: { title: 'Not sure what to choose?', text: 'Send a gift card from KSh 1,000.', image: '/images/gift-cards/promo-fan.svg', name: 'Gift cards, not sure what to choose? Send a gift card from KSh 1,000' },
  },
  tables: {
    cards: env('GIFT_CARDS_TABLE', 'Gift Cards'),
    ledger: env('GIFT_CARD_LEDGER_TABLE', 'Gift Card Ledger'),
  },
};
