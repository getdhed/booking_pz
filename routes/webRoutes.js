const express = require('express');
const { rooms, roomNumberInUse, hasRoomBookings } = require('../data/store');

const validateWebRoom = require('../validation/webRoom');
const webAuth = require('../middlewares/webAuth');
const { startSession, endSession } = require('../middlewares/webSession');
const { loginOptions, matchesToken } = require('../config/access');
const validationSettings = require('../config/validationSettings');

function readRoom(id) {
  return /^[1-9]\d*$/.test(id) ? rooms.get(Number(id)) : undefined;
}

function createWebRoutes() {
  const router = express.Router();
  router.use(webAuth);

  router.get('/login', (req, res) => {
    res.render('login', { title: 'Учебный вход', loginOptions, invalidRole: null });
  });
  router.get('/login/:role', (req, res, next) => {
    const option = loginOptions.find(entry => entry.role === req.params.role);
    if (!option) return next();
    return res.redirect('/login#login-' + option.role);
  });
  router.post('/login/:role',
    webAuth.requireSameOrigin,
    express.urlencoded({ extended: false, limit: '2kb', parameterLimit: 2 }),
    (req, res, next) => {
      const option = loginOptions.find(entry => entry.role === req.params.role);
      if (!option) return next();
      if (option.requiresToken && !matchesToken(option.role, req.body?.token)) {
        return res.status(401).render('login', {
          title: 'Учебный вход', loginOptions, invalidRole: option.role
        });
      }

      startSession(req, res, option.role);
      return res.redirect(303, option.role === 'superadmin' ? '/api-check?resource=users' : '/');
    }
  );
  router.post('/logout', webAuth.requireSameOrigin, (req, res) => {
    endSession(req, res);
    res.redirect(303, '/login');
  });
  router.get('/api-check', (req, res) => {
    const resource = ['rooms', 'users', 'bookings'].includes(req.query.resource)
      ? req.query.resource
      : 'rooms';
    res.render('api-check', { title: 'Проверка API', resource });
  });

  router.get('/', webAuth.requireUser, (req, res) => {
    res.render('index', { title: 'Переговорные комнаты', rooms: rooms.list() });
  });

  router.get('/item/:id', webAuth.requireUser, (req, res) => {
    const room = readRoom(req.params.id);
    if (!room) {
      return res.status(404).render('404', { title: 'Комната не найдена' });
    }

    return res.render('item', { title: room.name, room });
  });

  router.get('/add', webAuth.requireUser, webAuth.requireAdmin, (req, res) => {
    res.render('add', {
      title: 'Добавить комнату',
      validation: validationSettings.room
    });
  });

  router.post('/add',
    webAuth.requireUser,
    webAuth.requireAdmin,
    webAuth.requireSameOrigin,
    express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 20 }),
    (req, res) => {
      const { errors, room } = validateWebRoom(req.body);
      if (!errors.length && roomNumberInUse(room.roomNumber)) {
        errors.push('Комната с таким номером уже существует.');
      }
      if (errors.length) {
        return res.status(400).render('400', { title: 'Проверьте данные', errors });
      }

      rooms.create(room);
      return res.redirect(303, '/');
    }
  );

  router.get('/error', webAuth.requireUser, webAuth.requireAdmin, (req, res, next) => {
    next(new Error('Учебная проверка страницы 500'));
  });

  router.post('/item/:id/delete', webAuth.requireUser, webAuth.requireAdmin, webAuth.requireSameOrigin, (req, res) => {
    const room = readRoom(req.params.id);
    if (!room) {
      return res.status(404).render('404', { title: 'Комната не найдена' });
    }
    if (hasRoomBookings(room.id)) {
      return res.status(409).render('409', { title: 'Комнату нельзя удалить', room });
    }

    rooms.remove(room.id);
    return res.redirect(303, '/');
  });

  return router;
}

module.exports = createWebRoutes;
