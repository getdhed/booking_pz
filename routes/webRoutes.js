const express = require('express');
const { rooms, roomNumberInUse, hasRoomBookings } = require('../data/store');

const validateWebRoom = require('../validation/webRoom');
const webAuth = require('../middlewares/webAuth');
const validationSettings = require('../config/validationSettings');

function readRoom(id) {
  return /^[1-9]\d*$/.test(id) ? rooms.get(Number(id)) : undefined;
}

function createWebRoutes() {
  const router = express.Router();
  router.use(webAuth);

  router.get('/login', (req, res) => res.render('login', { title: 'Учебный вход' }));
  router.get('/login/admin', (req, res) => res.redirect('/?auth=1&role=admin'));
  router.get('/login/user', (req, res) => res.redirect('/?auth=1&role=user'));
  router.get('/logout', (req, res) => res.redirect('/login'));
  router.get('/api-check', (req, res) => res.render('api-check', { title: 'Проверка API' }));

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
      return res.redirect(303, '/?auth=1&role=admin');
    }
  );

  router.get('/error', webAuth.requireUser, webAuth.requireAdmin, (req, res, next) => {
    next(new Error('Учебная проверка страницы 500'));
  });

  router.post('/item/:id/delete', webAuth.requireUser, webAuth.requireAdmin, (req, res) => {
    const room = readRoom(req.params.id);
    if (!room) {
      return res.status(404).render('404', { title: 'Комната не найдена' });
    }
    if (hasRoomBookings(room.id)) {
      return res.status(409).render('409', { title: 'Комнату нельзя удалить', room });
    }

    rooms.remove(room.id);
    return res.redirect('/?auth=1&role=admin');
  });

  return router;
}

module.exports = createWebRoutes;
