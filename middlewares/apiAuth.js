const { timingSafeEqual } = require('node:crypto');
const { ApiError } = require('./apiErrors');

const apiToken = Buffer.from(process.env.API_TOKEN || 'pz22-demo');

function requireApiToken(req, res, next) {
  const match = /^Bearer (\S+)$/i.exec(req.get('Authorization') || '');
  const provided = Buffer.from(match ? match[1] : '');

  if (provided.length !== apiToken.length || !timingSafeEqual(provided, apiToken)) {
    res.set('WWW-Authenticate', 'Bearer');
    return next(new ApiError(401, 'unauthorized', 'Укажите действительный Bearer-токен.'));
  }

  return next();
}

module.exports = requireApiToken;
