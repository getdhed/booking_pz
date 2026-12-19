const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

function derive(email, password, salt) {
  return scryptSync(JSON.stringify([email, password]), salt, 32);
}

function credentialHash(email, password) {
  const salt = randomBytes(16);
  const digest = derive(email, password, salt);
  return 'scrypt$' + salt.toString('hex') + '$' + digest.toString('hex');
}

function matchesCredentials(email, password, storedHash) {
  // Одинаковая вычислительная работа и для существующей, и для неизвестной почты.
  const [, salt, digest] = (storedHash || ('scrypt$' + '0'.repeat(32) + '$' + '0'.repeat(64))).split('$');
  const actual = derive(email, password, Buffer.from(salt, 'hex'));
  return timingSafeEqual(actual, Buffer.from(digest, 'hex')) && Boolean(storedHash);
}

module.exports = { credentialHash, matchesCredentials };
