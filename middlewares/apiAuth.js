const { canWrite, roleForToken } = require('../config/access');
const { sessionRole, isSameOrigin } = require('./webSession');
const { ApiError } = require('./apiErrors');

function requireWriteAccess(resource) {
  return async (req, res, next) => {
    const authorization = req.get('Authorization');
    let role;
    if (authorization === undefined) {
      role = await sessionRole(req);
      if (role && !isSameOrigin(req)) {
        return next(new ApiError(403, 'forbidden', 'Отправьте запрос со страницы этого сайта.'));
      }
    } else {
      const match = /^Bearer (\S+)$/i.exec(authorization);
      if (match) role = roleForToken(match[1]);
    }

    if (!role) {
      res.set('WWW-Authenticate', 'Bearer');
      return next(new ApiError(401, 'unauthorized', 'Войдите на сайт или укажите действительный Bearer-токен.'));
    }
    if (!canWrite(role, resource)) {
      return next(new ApiError(403, 'forbidden', 'У вашей роли нет прав на изменение этого ресурса.'));
    }

    req.actorRole = role;
    next();
  };
}

module.exports = requireWriteAccess;
