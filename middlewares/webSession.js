const { randomBytes } = require('node:crypto');
const { roleNames } = require('../config/access');
const { getRegisteredUser, readStore } = require('../data/store');

const cookieName = 'pz23_session';
const sessionLifetime = 8 * 60 * 60 * 1000;
const sessions = new Map();

function sessionId(req) {
  const match = /(?:^|;\s*)pz23_session=([a-f0-9]{64})(?:;|$)/.exec(req.get('Cookie') || '');
  return match?.[1];
}

async function sessionUser(req) {
  const id = sessionId(req);
  const session = sessions.get(id);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(id);
    return null;
  }
  if (session.role === 'user') {
    const user = await readStore(() => getRegisteredUser(session.userId));
    if (!user) {
      sessions.delete(id);
      return null;
    }
    return { id: user.id, name: user.name, email: user.email, role: session.role };
  }
  return { role: session.role, name: roleNames[session.role] };
}

async function sessionRole(req) {
  return (await sessionUser(req))?.role;
}

function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' };
}

function startSession(req, res, role, userId) {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(id);
  }
  sessions.delete(sessionId(req));
  const id = randomBytes(32).toString('hex');
  sessions.set(id, { role, userId, expiresAt: now + sessionLifetime });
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

module.exports = { sessionRole, sessionUser, startSession, endSession, isSameOrigin };
