const { canWrite } = require('../config/access');
const { sessionUser, isSameOrigin } = require('./webSession');

async function webAuth(req, res, next) {
  req.webUser = await sessionUser(req);
  const role = req.webUser?.role;
  res.locals.currentUser = req.webUser;
  res.locals.canManageRooms = canWrite(role, 'rooms');
  res.locals.canManageUsers = canWrite(role, 'users');
  res.locals.navigationPath = req.path.toLowerCase().replace(/\/+$/, '') || '/';
  res.set('Cache-Control', 'no-store');
  next();
}

function requireUser(req, res, next) {
  if (!req.webUser) {
    return res.redirect(302, '/login');
  }

  next();
}

function requireAdmin(req, res, next) {
  if (!canWrite(req.webUser?.role, 'rooms')) {
    return res.status(403).render('403', {
      title: 'Доступ запрещён',
      message: 'Для этого действия нужны права администратора.'
    });
  }

  next();
}

function requireSameOrigin(req, res, next) {
  if (!isSameOrigin(req)) {
    return res.status(403).render('403', {
      title: 'Доступ запрещён',
      message: 'Отправьте форму со страницы этого сайта.'
    });
  }

  next();
}

module.exports = webAuth;
module.exports.requireUser = requireUser;
module.exports.requireAdmin = requireAdmin;
module.exports.requireSameOrigin = requireSameOrigin;
