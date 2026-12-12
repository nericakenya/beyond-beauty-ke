/**
 * Product page gallery (V2 colour gallery, spec section 15).
 *
 * buildGallery({ images, colours, sales, ... }) -> { items, colours, missing }
 *   items   one flat list: each colour's photos in a batch (colour order), then ONE group photo last
 *           { thumb, full, colour: 'Black' | null, group: boolean, filename }
 *   colours the colours in gallery order, with how many photos each has: [{ colour, count, first }]
 *   missing colours that have no photo of their own (the page sends them to the group photo)
 *
 * Group photo = a photo with no colour in its name, named "All", or with the word "group" in its file name.
 * If there are several, only the first is kept.
 *
 * Colour order: A the order of the colour options (alphabetical); B a colour whose photo has a
 * model (file name has "model") goes first; C when sales exist the best seller goes first (C beats B).
 */
const hasWord = (w, text) => new RegExp('(^|[^a-z])' + w + '([^a-z]|$)', 'i').test(text || '');
const isGroupName = (img) => !img.name || /^all$/i.test(img.name.trim()) || hasWord('group', img.filename) || hasWord('group', img.name);
const hasModel = (img) => hasWord('model', img.filename);

function buildGallery({ images, colours, sales }) {
  const list = Array.isArray(images) ? images : [];
  const options = [...new Set((colours || []).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const own = new Map(options.map((c) => [c, []]));
  let group = null;
  for (const img of list) {
    if (img.name && own.has(img.name) && !hasWord('group', img.filename)) own.get(img.name).push(img);
    else if (!group && isGroupName(img)) group = img;
    else if (!group && img.name && !own.has(img.name)) group = img; // tagged with a colour that is not an option: treat as the group photo
  }

  let order = options.slice(); // rule A
  const modelFirst = order.filter((c) => own.get(c).some(hasModel));
  if (modelFirst.length) order = [...modelFirst, ...order.filter((c) => !modelFirst.includes(c))]; // rule B
  const sold = sales || {};
  const top = order.filter((c) => (sold[c] || 0) > 0).sort((a, b) => (sold[b] || 0) - (sold[a] || 0))[0];
  if (top) order = [top, ...order.filter((c) => c !== top)]; // rule C overrides B

  const items = [];
  const summary = [];
  const missing = [];
  for (const c of order) {
    const imgs = own.get(c);
    if (!imgs.length) { missing.push(c); continue; }
    // A model photo leads its colour's batch only for rule B; otherwise keep the upload order
    imgs.forEach((i) => items.push({ thumb: i.thumb, full: i.full, colour: c, group: false, filename: i.filename || '' }));
    summary.push({ colour: c, count: imgs.length, first: items.length - imgs.length });
  }
  if (group) items.push({ thumb: group.thumb, full: group.full, colour: null, group: true, filename: group.filename || '' });
  // Colours with no photos still appear in the order so the page can step through them
  return { items, colours: summary, missing, order };
}

module.exports = { buildGallery, isGroupName, hasModel };
