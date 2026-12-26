const express = require('express');
const crypto = require('crypto');
const s = require('./store');
const { fail, sign, auth, point, km } = require('./util');
const { NEXT, view, publish } = require('./orders');
const { tick, accept } = require('./dispatch');

const app = express();
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
const uid = () => crypto.randomUUID();
const getOrder = (req) => {
  const o = s.orders.get(req.params.id);
  if (!o) fail(404, 'NOT_FOUND', 'Order not found');
  const { sub, role } = req.user;
  if (role !== 'admin' && ![o.customer_id, o.restaurant_id, o.rider_id].includes(sub))
    fail(403, 'FORBIDDEN', 'Not your order');
  return o;
};
const self = (req) => { if (req.user.sub !== req.params.id) fail(403, 'FORBIDDEN', 'Not your account'); };

app.get('/health', (req, res) => res.json({ ok: true }));
app.get('/docs', (req, res) => res.json(require('./openapi.json')));

if (process.env.ENABLE_EVAL_HOOKS === 'true') app.post('/api/eval/actors', (req, res) => {
  const { riders = 0, restaurants = 0, customers = 0, rider_capacity = 2 } = req.body;
  const near = point(req.body.near);
  const make = (n, map, role, extra) => Array.from({ length: Math.min(Number(n) || 0, 500) }, () => {
    const id = uid();
    map.set(id, { id, ...extra });
    return { id, token: sign(id, role), ...(role === 'rider' && { capacity: extra.capacity }) };
  });
  res.status(201).json({
    riders: make(riders, s.riders, 'rider', { capacity: rider_capacity }),
    restaurants: make(restaurants, s.restaurants, 'restaurant', { location: near }),
    customers: make(customers, s.customers, 'customer', {}),
  });
});

app.post('/api/auth/admin', (req, res) => {
  if (!process.env.ADMIN_PASSWORD || req.body.password !== process.env.ADMIN_PASSWORD)
    fail(401, 'UNAUTHORIZED', 'Wrong password');
  res.json({ token: sign('admin', 'admin') });
});

app.post('/api/orders', auth('customer'), (req, res) => {
  const key = req.get('Idempotency-Key');
  if (!key) fail(400, 'VALIDATION', 'Idempotency-Key header required');
  const scoped = `${req.user.sub}:${key}`;
  const hash = JSON.stringify(req.body);
  const seen = s.idem.get(scoped);
  if (seen) {
    if (seen.hash !== hash) fail(422, 'KEY_REUSED', 'Key used with a different body');
    return res.status(200).json(view(s.orders.get(seen.id)));
  }
  const { restaurant_id, items, location } = req.body;
  const shop = s.restaurants.get(restaurant_id);
  if (!shop) fail(400, 'VALIDATION', 'Unknown restaurant_id');
  if (!Array.isArray(items) || !items.length || !items.every((i) => i?.price > 0 && Number.isInteger(i.qty) && i.qty > 0))
    fail(400, 'VALIDATION', 'items need price and qty');
  const o = { id: uid(), status: 'PLACED', paid: false, total: items.reduce((t, i) => t + i.price * i.qty, 0),
    customer_id: req.user.sub, restaurant_id, rider_id: null, items, pickup: shop.location, drop: point(location),
    created_at: Date.now() };
  s.orders.set(o.id, o);
  s.idem.set(scoped, { hash, id: o.id });
  res.status(201).json(view(o));
});

app.post('/api/orders/:id/status', auth(), (req, res) => {
  const o = getOrder(req);
  const to = req.body.status;
  if (!NEXT[o.status].includes(to)) fail(409, 'ILLEGAL_TRANSITION', `${o.status} -> ${to} not allowed`);
  const allowed = { ACCEPTED: ['restaurant'], READY: ['restaurant'], PICKED_UP: ['rider'],
    DELIVERED: ['rider'], CANCELLED: ['customer', 'restaurant'] };
  if (req.user.role !== 'admin' && !allowed[to].includes(req.user.role)) fail(403, 'FORBIDDEN', 'Role not allowed');
  if (req.user.role === 'customer' && o.status !== 'PLACED') fail(409, 'CANCEL_CLOSED', 'Too late to cancel');
  if (to === 'ACCEPTED' && !o.paid) fail(409, 'UNPAID', 'Payment not received');
  o.status = to;
  publish(o);
  res.json(view(o));
});

app.get('/api/orders/:id', auth(), (req, res) => res.json(view(getOrder(req))));
app.get('/api/orders/:id/track', auth(), (req, res) => {
  const o = getOrder(req);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  if (!s.streams.has(o.id)) s.streams.set(o.id, new Set());
  s.streams.get(o.id).add(res);
  res.write(`data: ${JSON.stringify(view(o))}\n\n`);
  req.on('close', () => s.streams.get(o.id).delete(res));
});

app.post('/api/riders/:id/location', auth('rider'), (req, res) => {
  self(req);
  const r = s.riders.get(req.params.id);
  if (!r) fail(404, 'NOT_FOUND', 'Rider not found');
  Object.assign(r, { location: point(req.body), seen: Date.now() });
  for (const o of s.orders.values()) if (o.rider_id === r.id && !['DELIVERED', 'CANCELLED'].includes(o.status)) publish(o);
  res.json({ ok: true });
});
app.get('/api/riders/:id/offers', auth('rider'), (req, res) => {
  self(req);
  res.json({ offers: [...s.offers.values()]
    .filter((f) => f.rider_id === req.params.id && f.state === 'PENDING' && f.expires > Date.now())
    .map((f) => ({ offer_id: f.id, order_id: f.order_id })) });
});
app.post('/api/riders/:id/offers/:offerId/accept', auth('rider'), (req, res) => {
  self(req);
  res.json(view(accept(req.params.id, req.params.offerId)));
});

app.post('/api/payments/webhook', (req, res) => {
  const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(req.get('X-Signature') || '') || [];
  if (!t || !process.env.WEBHOOK_SECRET || !req.rawBody) fail(401, 'BAD_SIGNATURE', 'Invalid signature');
  const good = crypto.createHmac('sha256', process.env.WEBHOOK_SECRET).update(`${t}.`).update(req.rawBody).digest();
  if (!crypto.timingSafeEqual(good, Buffer.from(v1, 'hex'))) fail(401, 'BAD_SIGNATURE', 'Invalid signature');
  if (Math.abs(Date.now() / 1000 - t) > 300) fail(401, 'STALE', 'Timestamp too old');
  const { id, type, data } = req.body;
  if (!id || type !== 'payment.succeeded') fail(400, 'VALIDATION', 'Unsupported event');
  if (s.events.has(id)) fail(409, 'REPLAY', 'Event already processed');
  const o = s.orders.get(data?.order_id);
  if (!o || data.amount !== o.total || o.status === 'CANCELLED') fail(400, 'VALIDATION', 'Order or amount mismatch');
  s.events.add(id);
  o.paid = true;
  if (o.status === 'PLACED') o.status = 'ACCEPTED';
  publish(o);
  res.json({ ok: true });
});

const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
app.post('/api/support/ask', auth('customer', 'admin'), (req, res) => {
  const n = (hits.get(req.user.sub) || 0) + 1;
  hits.set(req.user.sub, n);
  if (n > 20) fail(429, 'RATE_LIMITED', 'Try again in a minute');
  req.params.id = req.body.order_id;
  const o = view(getOrder(req));
  const delay_reason = !o.paid ? 'PAYMENT_PENDING' : o.status === 'ACCEPTED' ? 'KITCHEN'
    : o.status === 'READY' && !o.rider_id ? 'NO_RIDER' : o.status === 'PICKED_UP' && km(o.rider_location, o.drop) > 3 ? 'DISTANCE' : 'NONE';
  res.json({ answer: `Your order is ${o.status}.${o.eta_minutes ? ` ETA about ${o.eta_minutes} min.` : ''}`, delay_reason });
});

app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  res.status(status).json({ error: { code: err.code || (status < 500 ? 'BAD_REQUEST' : 'INTERNAL'), message: status < 500 ? err.message : 'Internal error' } });
});
setInterval(tick, 500);
app.listen(process.env.PORT || 3000, () => console.log('Server up'));
