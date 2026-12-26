const s = require('./store');
const { km } = require('./util');

const NEXT = { PLACED: ['ACCEPTED', 'CANCELLED'], ACCEPTED: ['READY', 'CANCELLED'],
  READY: ['PICKED_UP', 'CANCELLED'], PICKED_UP: ['DELIVERED'], DELIVERED: [], CANCELLED: [] };

function view(o) {
  const rider = s.riders.get(o.rider_id);
  let eta_minutes = null;
  if (rider?.location && !['DELIVERED', 'CANCELLED'].includes(o.status)) {
    const d = o.status === 'PICKED_UP' ? km(rider.location, o.drop)
      : km(rider.location, o.pickup) + km(o.pickup, o.drop);
    eta_minutes = Math.ceil(d / 20 * 60); // assumes 20 km/h
  }
  return { ...o, rider_location: rider?.location || null, eta_minutes };
}
function publish(o) {
  for (const res of s.streams.get(o.id) || []) res.write(`data: ${JSON.stringify(view(o))}\n\n`);
}
module.exports = { NEXT, view, publish };
