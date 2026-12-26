const crypto = require('crypto');
const s = require('./store');
const { km, fail } = require('./util');
const { publish } = require('./orders');

const live = (f) => f.state === 'PENDING' && f.expires > Date.now();
const load = (id) =>
  [...s.orders.values()].filter((o) => o.rider_id === id && !['DELIVERED', 'CANCELLED'].includes(o.status)).length +
  [...s.offers.values()].filter((f) => f.rider_id === id && live(f)).length; // pending offers reserve a slot

function tick() {
  for (const o of s.orders.values()) {
    if (o.status !== 'READY' || o.rider_id) continue;
    const mine = [...s.offers.values()].filter((f) => f.order_id === o.id);
    if (mine.some(live)) continue;
    const free = [...s.riders.values()].filter((r) => r.location && Date.now() - r.seen < 60000 &&
      load(r.id) < r.capacity && km(r.location, o.pickup) <= 5);
    const tried = new Set(mine.map((f) => f.rider_id));
    const pool = free.some((r) => !tried.has(r.id)) ? free.filter((r) => !tried.has(r.id)) : free;
    const best = pool.sort((a, b) => km(a.location, o.pickup) - km(b.location, o.pickup))[0];
    if (!best) continue;
    const id = crypto.randomUUID();
    s.offers.set(id, { id, order_id: o.id, rider_id: best.id, state: 'PENDING', expires: Date.now() + 30000 });
  }
}
function accept(riderId, offerId) {
  const f = s.offers.get(offerId);
  if (!f || f.rider_id !== riderId) fail(404, 'NOT_FOUND', 'Offer not found');
  const o = s.orders.get(f.order_id);
  if (!live(f) || o.rider_id || o.status !== 'READY') fail(409, 'OFFER_UNAVAILABLE', 'Offer expired or taken');
  f.state = 'ACCEPTED';
  o.rider_id = riderId;
  publish(o);
  return o;
}
module.exports = { tick, accept };
