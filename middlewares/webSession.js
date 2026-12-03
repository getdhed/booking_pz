const { randomBytes } = require('node:crypto');

const cookieName = 'pz22_session';
const sessionLifetime = 8 * 60 * 60 * 1000;
const sessions = new Map();

function sessionId(req) {
  const match = /(?:^|;\s*)pz22_session=([a-f0-9]{64})(?:;|$)/.exec(req.get('Cookie') || '');
  return match?.[1];
}

function sessionRole(req) {
  const id = sessionId(req);
  const session = sessions.get(id);
  if (!session) return undefined;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(id);
    return undefined;
  }
  return session.role;
}

function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' };
}

function startSession(req, res, role) {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(id);
  }
  sessions.delete(sessionId(req));
  const id = randomBytes(32).toString('hex');
  sessions.set(id, { role, expiresAt: now + sessionLifetime });
  res.cookie(cookieName, id, { ...cookieOptions(req), maxAge: sessionLifetime });
}

function endSession(req, res) {
  sessions.delete(sessionId(req));
  res.clearCookie(cookieName, cookieOptions(req));
}

function isSameOrigin(req) {
  const origin = req.get('Origin');
  return !origin || origin === req.protocol + '://' + req.get('Host');
}

module.exports = { sessionRole, startSession, endSession, isSameOrigin };
