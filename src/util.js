const jwt = require('jsonwebtoken');
const secret = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

const fail = (status, code, message) => { throw Object.assign(new Error(message), { status, code }); };
const sign = (id, role) => jwt.sign({ sub: id, role }, secret, { expiresIn: '7d' });
const auth = (...roles) => (req, res, next) => {
  try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), secret); }
  catch { fail(401, 'UNAUTHORIZED', 'Missing or invalid token'); }
  if (roles.length && !roles.includes(req.user.role)) fail(403, 'FORBIDDEN', 'Role not allowed');
  next();
};
const point = (p) => {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180)
    fail(400, 'VALIDATION', 'Valid lat and lng required');
  return { lat: p.lat, lng: p.lng };
};
const km = (a, b) => {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
module.exports = { fail, sign, auth, point, km };
