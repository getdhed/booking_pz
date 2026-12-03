const { timingSafeEqual } = require('node:crypto');

const roleNames = {
  user: 'Пользователь',
  admin: 'Администратор',
  superadmin: 'Супер-администратор'
};

const tokens = {
  admin: process.env.API_TOKEN || 'pz22-demo',
  superadmin: process.env.SUPER_ADMIN_API_TOKEN || 'pz22-super-demo'
};

if (tokens.admin === tokens.superadmin) {
  throw new Error('Для администратора и супер-администратора нужны разные токены.');
}

const loginOptions = [
  { role: 'user', requiresToken: false },
  { role: 'admin', requiresToken: Boolean(process.env.API_TOKEN) },
  { role: 'superadmin', requiresToken: Boolean(process.env.SUPER_ADMIN_API_TOKEN) }
].map(option => ({ ...option, name: roleNames[option.role] }));

function canWrite(role, resource) {
  return role === 'superadmin' || (role === 'admin' && resource !== 'users');
}

function matchesToken(role, provided) {
  if (!Object.hasOwn(tokens, role) || typeof provided !== 'string') return false;

  const expected = Buffer.from(tokens[role]);
  const actual = Buffer.from(provided);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function roleForToken(token) {
  return Object.keys(tokens).find(role => matchesToken(role, token));
}

module.exports = { roleNames, loginOptions, canWrite, matchesToken, roleForToken };
