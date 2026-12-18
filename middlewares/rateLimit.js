const { ApiError } = require('./apiErrors');

function createWriteRateLimit({ max = Number(process.env.RATE_LIMIT_MAX || 40), windowMs = 20000 } = {}) {
  if (!Number.isSafeInteger(max) || max < 1) throw new Error('RATE_LIMIT_MAX должен быть положительным целым числом.');
  const requests = new Map();
  return (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const now = Date.now();
    for (const [ip, bucket] of requests) {
      if (bucket.until <= now) requests.delete(ip);
    }
    const ip = req.ip;
    const bucket = requests.get(ip) || { count: 0, until: now + windowMs };
    if (bucket.count >= max) {
      res.set('Retry-After', String(Math.ceil((bucket.until - now) / 1000)));
      return next(new ApiError(429, 'rate_limit', 'Слишком много запросов на изменение. Повторите позже.'));
    }
    bucket.count++;
    requests.set(ip, bucket);
    next();
  };
}

module.exports = createWriteRateLimit;
