const express = require('express');
const { rooms, roomNumberInUse, hasRoomBookings, readStore, writeStore } = require('../data/store');

const validateWebRoom = require('../validation/webRoom');
const webAuth = require('../middlewares/webAuth');
const { startSession, endSession } = require('../middlewares/webSession');
const { loginOptions, matchesToken } = require('../config/access');
const accounts = require('../data/accounts');
const validationSettings = require('../config/validationSettings');
const { parseId, parseRevision } = require('../controllers/apiController');

function readRoom(id) {
  return readStore(() => rooms.get(parseId(id)));
}

const roomFields = Object.keys(validationSettings.room);
const parseForm = express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 20 });

function roomForm(req, res, options = {}) {
  const { room = null, values = room || {}, errors = [], conflict = null, status = 200, revision = room?.revision } = options;
  return res.status(status).render('add', {
    title: room ? 'Редактировать комнату' : 'Добавить комнату',
    validation: validationSettings.room, room, values, errors, conflict, revision
  });
}

function submittedRoom(body) {
  return Object.fromEntries(roomFields.map(field => [field, body?.[field] ?? '']));
}

function validateRoomForm(body, id) {
  const checked = validateWebRoom(body);
  if (!checked.errors.length && roomNumberInUse(checked.room.roomNumber, id)) {
    return { ...checked, errors: ['Комната с таким номером уже существует.'], status: 409 };
  }
  return { ...checked, status: 400 };
}

function unchangedField(value, base) {
  if (typeof value !== 'string') return false;
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  if (typeof base === 'number' && /^-?\d+$/.test(normalized)) return Number(normalized) === base;
  return normalized === String(base ?? '');
}

function renderConflict(res, error, id) {
  return res.status(409).render('409', {
    title: 'Конфликт изменений', roomId: id, error, room: error.details?.current
  });
}

function createWebRoutes() {
  const router = express.Router();
  router.use(webAuth);

  router.get('/login', (req, res) => {
    res.render('login', { title: 'Вход', loginOptions, invalidRole: null, loginError: null });
  });
  router.post('/login/user', webAuth.requireSameOrigin, parseForm, async (req, res, next) => {
    try {
      const user = await accounts.authenticate(req.body);
      startSession(req, res, 'user', user.id);
      res.redirect(303, '/');
    } catch (error) {
      if (![400, 401].includes(error.status)) return next(error);
      return res.status(error.status).render('login', {
        title: 'Вход', loginOptions, invalidRole: null,
        loginError: Array.isArray(error.details) ? error.details.join(' ') : error.message
      });
    }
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
          title: 'Вход', loginOptions, invalidRole: option.role, loginError: null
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

  router.get('/', webAuth.requireUser, async (req, res) => {
    res.render('index', { title: 'Переговорные комнаты', rooms: await readStore(() => rooms.list()) });
  });

  router.get('/item/:id', webAuth.requireUser, async (req, res) => {
    const room = await readRoom(req.params.id);
    if (!room) {
      return res.status(404).render('404', { title: 'Комната не найдена' });
    }

    return res.render('item', { title: room.name, room });
  });

  router.get('/add', webAuth.requireUser, webAuth.requireAdmin, (req, res) => {
    roomForm(req, res);
  });

  router.post('/add',
    webAuth.requireUser,
    webAuth.requireAdmin,
    webAuth.requireSameOrigin,
    parseForm,
    async (req, res) => {
      const { errors, status } = await writeStore(() => {
        const checked = validateRoomForm(req.body);
        if (!checked.errors.length) rooms.create(checked.room);
        return checked;
      });
      if (errors.length) {
        return roomForm(req, res, { values: submittedRoom(req.body), errors, status });
      }

      return res.redirect(303, '/');
    }
  );

  router.get('/item/:id/edit', webAuth.requireUser, webAuth.requireAdmin, async (req, res) => {
    const room = await readRoom(req.params.id);
    if (!room) return res.status(404).render('404', { title: 'Комната не найдена' });
    return roomForm(req, res, { room });
  });

  router.post('/item/:id/edit', webAuth.requireUser, webAuth.requireAdmin, webAuth.requireSameOrigin, parseForm, async (req, res) => {
    const id = parseId(req.params.id);
    const values = submittedRoom(req.body);
    const revision = parseRevision(req.body?.revision, true);
    try {
      const { current, checked } = await writeStore(() => {
        const current = rooms.assertRevision(id, revision, 'put', req.webUser.role, values);
        const checked = validateRoomForm(values, id);
        if (!checked.errors.length) rooms.replace(id, checked.room, current, req.webUser.role);
        return { current, checked };
      });
      if (checked.errors.length) {
        return roomForm(req, res, { room: current, values, errors: checked.errors, status: checked.status });
      }
      return res.redirect(303, '/item/' + id);
    } catch (error) {
      if (error.code !== 'stale_revision') throw error;
      const { current: latest, base } = error.details;
      if (!latest) return renderConflict(res, error, id);

      // Трёхстороннее сравнение: поля, которые автор не менял,
      // берём из текущей версии; введённые правки оставляем в форме.
      const merged = { ...values };
      if (base) {
        for (const field of roomFields) {
          if (unchangedField(values[field], base[field])) merged[field] = latest[field];
        }
      }
      return roomForm(req, res, {
        room: latest, values: merged, status: 409,
        errors: [error.message, 'Сравните актуальные данные и предложенные значения перед повторным сохранением.'],
        conflict: error.details
      });
    }

  });

  router.get('/archive', webAuth.requireUser, webAuth.requireAdmin, async (req, res) => {
    const id = req.query.roomId === undefined ? undefined : parseId(req.query.roomId);
    const events = await readStore(() => rooms.history(id));
    res.render('archive', { title: 'Архив комнат', events, roomId: id });
  });

  router.get('/error', webAuth.requireUser, webAuth.requireAdmin, (req, res, next) => {
    next(new Error('Учебная проверка страницы 500'));
  });

  router.post('/item/:id/delete', webAuth.requireUser, webAuth.requireAdmin, webAuth.requireSameOrigin, parseForm, async (req, res) => {
    const id = parseId(req.params.id);
    const revision = parseRevision(req.body?.revision, true);
    let blockedRoom;
    try {
      blockedRoom = await writeStore(() => {
        const room = rooms.assertRevision(id, revision, 'delete', req.webUser.role);
        if (hasRoomBookings(room.id)) return room;
        rooms.remove(room.id, room, req.webUser.role);
      });
    } catch (error) {
      if (error.code === 'stale_revision') return renderConflict(res, error, id);
      throw error;
    }
    if (blockedRoom) {
      return res.status(409).render('409', {
        title: 'Комнату нельзя удалить', room: blockedRoom, roomId: id,
        error: { message: 'У комнаты есть бронирования.' }
      });
    }

    return res.redirect(303, '/');
  });

  return router;
}

module.exports = createWebRoutes;
