// Tools Joy can call. Each runs in code; prices and totals never come from the model.
const shop = require('./shop');
const orders = require('./orders');
const promo = require('./promo');
const delivery = require('./delivery');
const conversations = require('./conversations');
const { notifyAdmins } = require('./notify');
const restock = require('./restock');
const airtable = require('./airtable');
const { config } = require('./config');
const wa = require('./whatsapp');
const orderEdit = require('./order-edit');
const hours = require('./hours');

const itemsSchema = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'Exact option code from get_product (a SKU like "MNB-004-BLAC"). Give either code, or name (+ option).' },
      name: { type: 'string', description: 'Product name exactly as written in a website checkout line, e.g. "Quilted Jewel Box · Blush Pink" (the part after " · " is the option)' },
      option: { type: 'string', description: 'Option (colour, size, length) if not already part of name' },
      qty: { type: 'integer', minimum: 1 },
    },
    required: ['qty'],
    additionalProperties: false,
  },
};

const TOOLS = [
  {
    name: 'search_products',
    description: 'Search the shop catalogue by words in the product name or category (e.g. "black shoulder bag", "snail mucin", "body wave 22"). Returns matching products with starting price, sale price, whether any option is in stock, units_sold (all-time), slow_moving (in-stock units flagged to clear), and browse_link (the category page, e.g. all rings). Products marked already_in_customers_order are in their current order — never offer those as alternatives. Use get_product for exact options, stock and details.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        max_results: { type: 'integer', minimum: 1, maximum: 15 },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_product',
    description: 'Full details for one product: every option (colour/size/length) with its order code, current price, was-price when on sale, and stock; plus description, materials, dimensions, how to use, ingredients and care. Pass product_id from search_products, or an option code the customer sent.',
    input_schema: {
      type: 'object',
      properties: {
        product_id: { type: 'string', description: 'Product ID starting with "rec"' },
        code: { type: 'string', description: 'An option code (SKU), e.g. from a "Code:" line in the customer message' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'quote_delivery',
    description: 'Delivery area, fee, free-delivery threshold, timing and payment rule for a place in Kenya. Pass what the customer typed (estate, road, landmark, town) or the latitude/longitude of a location pin they shared.',
    input_schema: {
      type: 'object',
      properties: {
        location: { type: 'string' },
        latitude: { type: 'number' },
        longitude: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'check_promo',
    description: 'Checks a promo code against the Promotions list for the given items and returns whether it is valid and the discount in KSh. Remember: free delivery does not apply when a promo code is used.',
    input_schema: {
      type: 'object',
      properties: { code: { type: 'string' }, items: itemsSchema },
      required: ['code', 'items'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_order',
    description: 'Creates the order (status Pending) with live prices, delivery fee, any promo discount and the total, and returns the reference and a ready summary. Use the reference ("Ref: BB-W…") from a checkout message when there is one. Safe to call again with the same ref — it returns the existing order.',
    input_schema: {
      type: 'object',
      properties: {
        customer_name: { type: 'string' },
        delivery_area: { type: 'string', enum: ['nairobi', 'metro', 'outside'], description: 'nairobi = Nairobi, metro = Greater Nairobi, outside = Rest of Kenya' },
        delivery_address: { type: 'string', description: 'Address, estate, building or landmark, as the customer gave it' },
        items: itemsSchema,
        phone_given: { type: 'string', description: 'Phone number written in the order, if different from their WhatsApp number. REQUIRED when the context says WhatsApp has not shared their number.' },
        promo_code: { type: 'string' },
        ref: { type: 'string', description: 'Reference from the checkout message, e.g. BB-W1A2B3C' },
        notes: { type: 'string', description: 'Anything Janet should know (e.g. preferred delivery time)' },
        removed_items: { type: 'array', items: { type: 'string' }, description: 'Checkout lines the customer AGREED to drop (e.g. out of stock), by name as written' },
        customer_accepted_new_prices: { type: 'boolean', description: 'true only after the customer agreed to a current price that differs from their checkout message' },
        location_pin: { type: 'object', description: 'Coordinates from a "Location pin:" line or a shared WhatsApp location', properties: { lat: { type: 'number' }, lng: { type: 'number' } }, required: ['lat', 'lng'], additionalProperties: false },
      },
      required: ['customer_name', 'delivery_area', 'delivery_address', 'items'],
      additionalProperties: false,
    },
  },
  {
    name: 'my_orders',
    description: "The customer's most recent orders (by their WhatsApp number): reference, status, payment status and totals.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'log_payment_claim',
    description: 'Records M-Pesa payment details the customer sent (from an SMS or screenshot) against their order, as UNVERIFIED, and alerts the team to check it. Does not mark anything paid.',
    input_schema: {
      type: 'object',
      properties: {
        mpesa_code: { type: 'string', description: 'Transaction code, e.g. SLK4H7Q2XE' },
        amount: { type: 'number' },
        payer_name: { type: 'string' },
        paid_at: { type: 'string', description: 'Date/time as shown in the message' },
        ref: { type: 'string', description: 'Order reference, if known' },
      },
      required: ['mpesa_code', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'save_contact_details',
    description: "Saves the customer's email and whether they agreed to hear about new arrivals and offers. Use only with details the customer gave in this chat, after a sale.",
    input_schema: {
      type: 'object',
      properties: {
        email: { type: 'string' },
        marketing_consent: { type: 'boolean', description: 'true only if the customer agreed to receive news and offers' },
      },
      required: ['email', 'marketing_consent'],
      additionalProperties: false,
    },
  },
  {
    name: 'restock_alert',
    description: "Adds this customer to the back-in-stock list for a sold-out product or option (and, if they give one, their email for an email alert); Joy messages them automatically when it is back. Calling it again with an email updates the same request. Use when the customer says yes to hearing when it's back.",
    input_schema: {
      type: 'object',
      properties: {
        product_id: { type: 'string', description: 'Product ID starting with "rec"' },
        code: { type: 'string', description: 'Option code (SKU) of the sold-out option, if there is one' },
        email: { type: 'string', description: 'Customer email for an email alert too, only if they gave one' },
      },
      required: ['product_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'send_product_photos',
    description: 'Sends 1–3 shop photos of one product to the customer on WhatsApp, straight away (before your text reply): one per colour when it comes in several colours, otherwise up to 3 shots. Use when the customer asks for pictures/photos of a product, or to see it on, or in another colour. Pass option to send up to 3 photos of just that colour. Your text reply then goes after the photos — keep it short and do not add the product link.',
    input_schema: {
      type: 'object',
      properties: {
        product_id: { type: 'string', description: 'Product ID starting with "rec" (from search_products or get_product)' },
        option: { type: 'string', description: 'Colour they asked about, if any, e.g. "Black"' },
      },
      required: ['product_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'react',
    description: "Puts a WhatsApp reaction (👍🏽 or ❤️) on the customer's latest message, instead of writing a reply. Use when their message is just an acknowledgement or closing that needs no answer (\"Okay\", \"Alright\", \"Sawa\", a 👍, or a thank-you once the order and payment are all done). Not for \"let me think\" (reply \"I'll be here when you're ready.\") or thanks for answering a question (reply \"You're welcome.\"). After reacting, write NO text.",
    input_schema: {
      type: 'object',
      properties: { emoji: { type: 'string', enum: ['👍🏽', '❤️'], description: '👍🏽 for okay/agreement/"let me think"; ❤️ for thanks or warm messages' } },
      required: ['emoji'],
      additionalProperties: false,
    },
  },
  {
    name: 'handoff_to_human',
    description: 'Quietly passes this chat to Janet, who continues it herself as Joy: the AI stops replying here and Janet is alerted. The customer is never told. Before calling it, give the customer a short holding line in your own voice (e.g. "Let me check on this and get back to you in a few minutes."). Use for complaints, refunds/exchanges, payment problems, a customer asking if they are talking to a person or a bot, or anything the tools cannot answer.',
    input_schema: {
      type: 'object',
      properties: {
        reason: { type: 'string', enum: ['customer_asked', 'complaint', 'refund_or_exchange', 'payment_issue', 'cannot_answer', 'order_change', 'other'] },
        summary: { type: 'string', description: 'One or two lines for Janet: who, what they need, what you already told them, any order reference' },
      },
      required: ['reason', 'summary'],
      additionalProperties: false,
    },
  },
];

// Tools only for a #tell instruction from Janet (ctx.admin is set). Customers' own chats never get them,
// and runTool refuses them without ctx.admin as a second lock.
const ADMIN_TOOLS = [
  {
    name: 'get_order',
    description: "Janet's instruction only. Shows an existing order: status, payment status, numbered lines (line, product, option, code, qty, unit price), subtotal, delivery fee, total and address, and whether it can be edited. Call this before update_order so you use the right line numbers. Without ref it uses this chat's latest order.",
    input_schema: { type: 'object', properties: { ref: { type: 'string', description: 'Order reference, e.g. BB-WTEST123' } }, additionalProperties: false },
  },
  {
    name: 'update_order',
    description: "Janet's instruction only. Changes an existing Pending order in Airtable and recalculates it in code: swap an item for another option (colour/size), set a quantity, remove an item, add an item, or change the delivery address. A swapped or added item is priced at today's price; other items keep their price. If the change would alter the order total, nothing is changed unless Janet's instruction clearly approved the new total (approve_price_change). Paid, delivered or discounted orders are refused. Reply to the customer only from the figures this returns, and only when ok is true.",
    input_schema: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: "Order reference. Leave out to use this chat's latest order." },
        changes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['swap', 'set_quantity', 'remove', 'add'] },
              line: { type: 'integer', description: 'Line number from get_order (not for add)' },
              to_code: { type: 'string', description: 'Option code (SKU) to swap to, e.g. "CLT-013-SNPR" (get it from get_product)' },
              code: { type: 'string', description: 'Option code (SKU) to add (for add)' },
              qty: { type: 'integer', minimum: 1, description: 'New quantity (set_quantity), or quantity for the swapped/added item' },
            },
            required: ['action'],
            additionalProperties: false,
          },
        },
        delivery_address: { type: 'string', description: 'New delivery address, as Janet gave it. The delivery fee is NOT recalculated for a new area.' },
        approve_price_change: { type: 'boolean', description: "true ONLY if Janet's instruction clearly approves the new total (e.g. \"change it and charge the difference\"). Never set it on your own." },
      },
      additionalProperties: false,
    },
  },
];
// What Joy can use when Janet gives an instruction: the normal tools, except the ones that would
// hand the chat over or react to a customer message that isn't there, plus the order tools.
const TELL_TOOLS = [...TOOLS.filter(t => !['handoff_to_human', 'react'].includes(t.name)), ...ADMIN_TOOLS];

const ksh = n => `KSh ${Number(n || 0).toLocaleString('en-KE')}`;

// ctx: { chatId, phone, username, profileName, conv }
// chatId is where replies go (a phone number, or a WhatsApp user ID "KE.…" for a customer
// whose username hides their number); phone is their number if known, else null.
const who = ctx => wa.chatLabel(ctx.chatId, ctx.username);
async function runTool(name, input, ctx) {
  switch (name) {
    case 'search_products': {
      let results = await shop.search(input.query, input.max_results || 8);
      // Mark products the customer already has in their checkout order — never offer those as alternatives
      const inOrder = orders.parseCheckoutLines(ctx.checkoutText).map(l => l.product);
      if (inOrder.length) {
        const norm = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim();
        results = results.map(r => inOrder.some(p => norm(r.name) === p || norm(r.name).startsWith(p) || p.startsWith(norm(r.name))) ? { ...r, already_in_customers_order: true } : r);
      }
      return results.length ? results : { results: [], note: 'Nothing matched. Try other words, or ask the customer for a photo or the product link.' };
    }
    case 'get_product': {
      let id = input.product_id;
      if (!id && input.code) {
        const hit = await shop.resolveCode(input.code);
        id = hit?.product?.id;
      }
      if (!id) return { error: 'No product found for that ID or code.' };
      return (await shop.product(id)) || { error: 'No product with that ID.' };
    }
    case 'quote_delivery': {
      if (!input.location && (input.latitude == null || input.longitude == null)) return { error: 'Give a location or a latitude/longitude.' };
      const q = await delivery.quote({ location: input.location, lat: input.latitude, lng: input.longitude });
      const closure = q.found ? hours.closureNow() : null; // public holiday: "same day" / "within hours" no longer applies
      return closure ? { ...q, timing: `Processed and delivered ${closure.when} (public holiday)`, public_holiday: closure.note } : q;
    }
    case 'check_promo': {
      const { lines, problems } = await orders.priceLines(input.items);
      if (problems.length) return { valid: false, problems };
      return promo.check(input.code, lines.map(l => ({ product_id: l.product_id, line_total: l.line_total })))
        .then(({ record_id, usage_count, ...r }) => r);
    }
    case 'create_order': {
      const given = input.phone_given ? orders.phoneDigits(input.phone_given) : null;
      if (!ctx.phone && !(given && /^254\d{9}$/.test(given))) {
        return { ok: false, problems: ['WhatsApp has not shared this customer\'s phone number, and no valid Kenyan phone number was given. Nothing was created. Ask the customer for the phone number for delivery and M-Pesa, then call create_order again with phone_given.'] };
      }
      const checkoutText = await orders.currentCheckout(ctx.checkoutText, input.ref); // not an earlier, finished checkout
      const result = await orders.createOrder({
        phone: ctx.phone || given,
        test: wa.isTestNumber(ctx.chatId),
        whatsappChat: ctx.phone ? null : who(ctx),
        customerName: input.customer_name || ctx.profileName,
        phoneGiven: input.phone_given,
        address: input.delivery_address,
        zone: input.delivery_area,
        requestedLines: input.items,
        promoCode: input.promo_code,
        ref: input.ref,
        notes: input.notes,
        pin: input.location_pin,
        checkoutText,
        removedItems: input.removed_items || [],
        acceptedNewPrices: input.customer_accepted_new_prices === true,
      });
      if (result.ok && !result.already_existed) {
        const firstNumber = !ctx.phone;   // remember the number they gave, for later orders and the payment thank-you
        if (firstNumber) ctx.phone = given;
        await conversations.setFields(ctx.conv, {
          ...(firstNumber ? { 'Order phone': given } : {}),
          'Web Ref': result.ref,
          Orders: [...new Set([...(ctx.conv.fields.Orders || []), result.order_record_id])],
        });
        await notifyAdmins(`🛍️ New order ${result.ref} — ${input.customer_name} (+${ctx.phone}${ctx.chatId !== ctx.phone ? ` · WhatsApp ${who(ctx)}` : ''})\n${result.admin_text}`);
      }
      const { order_record_id, admin_text, ...forModel } = result;
      const closure = result.ok ? hours.closureNow() : null;
      if (closure) { forModel.timing = `Processed and delivered ${closure.when} (public holiday)`; forModel.public_holiday = closure.note; }
      return forModel;
    }
    case 'my_orders':
      if (!ctx.phone) return { orders: [], note: 'WhatsApp has not shared this customer\'s number and no order has been placed in this chat, so their orders can\'t be looked up here. If they ask about an earlier order, hand over (handoff_to_human).' };
      return { orders: await orders.ordersForPhone(ctx.phone) };
    case 'log_payment_claim': {
      const r = await orders.logPaymentClaim({ phone: ctx.phone, chat: who(ctx), ref: input.ref, mpesaCode: input.mpesa_code, amount: input.amount, payerName: input.payer_name, paidAt: input.paid_at });
      if (r.ok) await notifyAdmins(`💳 Payment to verify — order ${r.ref || '?'} (${who(ctx)})\nM-Pesa ${input.mpesa_code} · ${ksh(input.amount)} · ${input.payer_name || 'payer ?'}${r.mismatch ? `\n⚠️ ${r.mismatch}` : ''}\nCheck the till statement, then set Payment Status in Airtable.`);
      return r;
    }
    case 'save_contact_details': {
      const email = String(input.email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'That does not look like an email address — ask the customer to check it.' };
      if (!ctx.phone) return { error: 'This customer\'s phone number is not known yet (WhatsApp hides it), so there is no customer record to save the email to. Skip this for now.' };
      const customer = await orders.upsertCustomer({ phone: ctx.phone, name: ctx.conv.fields.Name || ctx.profileName });
      await airtable.update(config.airtable.tables.customers, customer.id, { Email: email, 'Marketing Consent': input.marketing_consent === true });
      return { ok: true };
    }
    case 'restock_alert': {
      const p = await shop.product(input.product_id);
      if (!p) return { error: 'No product with that ID.' };
      const hit = input.code ? await shop.resolveCode(input.code) : null;
      const option = hit?.variant ? shop.variantLabel(hit.variant) : null;
      const mail = input.email ? String(input.email).trim() : null;
      if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return { error: 'That does not look like an email address — ask the customer to check it.' };
      const r = await restock.add({ phone: ctx.chatId, name: ctx.conv.fields.Name || ctx.profileName, productId: p.product_id, variantId: hit?.variant?.id || null, option, email: mail, source: 'WhatsApp' });
      return { ok: true, note: r.already_waiting ? 'They were already on the list.' : 'Saved. Stock is checked twice a day; Joy messages them on WhatsApp once it is back.' };
    }
    case 'send_product_photos': {
      const r = await shop.photos(input.product_id, input.option);
      if (!r) return { error: 'No product with that ID.' };
      if (!r.photos.length) return { sent: 0, note: 'This product has no photos in the shop. Say you will check and get back to them, and hand over (handoff_to_human, reason other). Never offer actual or live photos.' };
      let sent = 0;
      for (const ph of r.photos) {
        try { await wa.sendImage(ctx.chatId, ph.url); sent++; } catch (e) { console.warn(`[photos] ${r.product.name}: ${e.message}`); }
      }
      if (!sent) return { sent: 0, error: 'The photos could not be sent. Say you will check and get back to them, and hand over (handoff_to_human, reason other). Never offer actual or live photos.' };
      const shown = [...new Set(r.photos.slice(0, sent).map(ph => ph.colour).filter(Boolean))];
      return { sent, product: r.product.name, colours_shown: shown, more_colours: r.more_colours, note: `${sent} photo${sent === 1 ? '' : 's'} sent to the customer${shown.length > 1 ? ` (one per colour: ${shown.join(', ')})` : ''}. Reply with one short line after the photos (no link)${r.more_colours.length ? `; mention it also comes in ${r.more_colours.join(', ')} and offer photos of those` : ''}, e.g. ask which colour they like or whether to order.` };
    }
    case 'react': {
      if (!ctx.messageId) return { error: 'No customer message to react to here. Write a short reply instead.' };
      await wa.sendReaction(ctx.chatId, ctx.messageId, input.emoji, { from: ctx.phoneNumberId });
      return { ok: true, note: 'Reaction sent. Do not write any text now.' };
    }
    case 'handoff_to_human': {
      await conversations.pause(ctx.conv, `${input.reason}: ${input.summary}`);
      await conversations.setFields(ctx.conv, { 'Needs attention': true });
      await notifyAdmins(`🙋 Chat needs you (${input.reason.replace(/_/g, ' ')}) — ${who(ctx)}${ctx.profileName ? ` (${ctx.profileName})` : ''}\n${input.summary}\nJoy told them she'd get back to them in a few minutes, and the AI is paused in this chat. Reply as Joy from the WhatsApp Business app. Send "#release ${ctx.chatId}" here to hand it back to Joy.`);
      return { ok: true, note: 'Chat passed to Janet, who will continue as Joy; the AI is now paused in this chat. Your reply must only be a short holding line in your own voice (e.g. "Let me check on this and get back to you in a few minutes.") — never mention Janet, a team or a handover.' };
    }
    case 'get_order':
    case 'update_order':
      if (!ctx.admin) return { error: 'This tool is only available when Janet gives an instruction.' };
      return name === 'get_order' ? orderEdit.getOrder(input, ctx) : orderEdit.updateOrder(input, ctx);
    default:
      return { error: `Unknown tool "${name}". Available: ${TOOLS.map(t => t.name).join(', ')}` };
  }
}

module.exports = { TOOLS, ADMIN_TOOLS, TELL_TOOLS, runTool };
