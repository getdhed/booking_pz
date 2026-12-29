const express = require('express');
const { rooms, users, bookings } = require('../data/store');
const { validateRoom, validateUser, validateBooking } = require('../validation/apiResources');
const requireWriteAccess = require('../middlewares/apiAuth');
const { ApiError } = require('../middlewares/apiErrors');
const createWriteRateLimit = require('../middlewares/rateLimit');
const { loginOptions, matchesToken, roleNames } = require('../config/access');
const { sessionUser, startSession, endSession, isSameOrigin } = require('../middlewares/webSession');
const accounts = require('../data/accounts');
const validationSettings = require('../config/validationSettings');
const {
  createCrudController, checkRoomDeletion, checkUserDeletion, listRoomBookings, listUserBookings, cancelBooking
} = require('../controllers/apiController');

const parseJson = express.json({ limit: '16kb' });

function requireJson(req, res, next) {
  if (Number(req.get('Content-Length')) === 0) {
    return next();
  }
  if (req.is('application/json') === false) {
    return next(new ApiError(415, 'unsupported_media_type', 'Укажите Content-Type: application/json.'));
  }
  return parseJson(req, res, next);
}

function handleOtherMethods(allow) {
  return (req, res, next) => {
    res.set('Allow', allow);
    if (req.method === 'OPTIONS') {
      return res.type('text').send(allow);
    }

    return next(new ApiError(405, 'method_not_allowed', 'Метод недоступен для этого маршрута.'));
  };
}

function crudRoutes(resource, controller) {
  const router = express.Router();
  const authorizeWrite = requireWriteAccess(resource);

  router.route('/')
    .get(controller.list)
    .post(authorizeWrite, requireJson, controller.create)
    .all(handleOtherMethods('GET, HEAD, OPTIONS, POST'));

  router.route('/history')
    .get(authorizeWrite, controller.history)
    .all(handleOtherMethods('GET, HEAD, OPTIONS'));
  router.route('/:id/history')
    .get(authorizeWrite, controller.history)
    .all(handleOtherMethods('GET, HEAD, OPTIONS'));

  router.route('/:id')
    .get(controller.get)
    .put(authorizeWrite, requireJson, controller.replace)
    .patch(authorizeWrite, requireJson, controller.patch)
    .delete(authorizeWrite, controller.remove)
    .all(handleOtherMethods('DELETE, GET, HEAD, OPTIONS, PATCH, PUT'));

  return router;
}

const apiRoutes = express.Router();
apiRoutes.use(createWriteRateLimit());

// React и прежние EJS-страницы используют одну серверную сессию.
function requireSameOrigin(req, res, next) {
  if (!isSameOrigin(req)) {
    return next(new ApiError(403, 'forbidden', 'Отправьте запрос со страницы этого сайта.'));
  }
  next();
}

apiRoutes.route('/session')
  .get(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      user: await sessionUser(req),
      loginOptions
    });
  })
  .post(requireSameOrigin, requireJson, (req, res, next) => {
    const option = loginOptions.find(entry => entry.role === req.body?.role);
    if (!option) {
      return next(new ApiError(400, 'validation_error', 'Выберите доступную роль.'));
    }
    if (option.requiresToken && !matchesToken(option.role, req.body?.token)) {
      return next(new ApiError(401, 'unauthorized', 'Неверный токен для этой роли.'));
    }
    startSession(req, res, option.role);
    res.set('Cache-Control', 'no-store').json({ user: { role: option.role, name: roleNames[option.role] } });
  })
  .delete(requireSameOrigin, (req, res) => {
    endSession(req, res);
    res.status(204).end();
  })
  .all(handleOtherMethods('GET, HEAD, OPTIONS, POST, DELETE'));

apiRoutes.route('/auth/register')
  .post(requireSameOrigin, requireJson, async (req, res) => {
    const user = await accounts.register(req.body);
    res.status(201).set('Cache-Control', 'no-store').json({
      user: { id: user.id, name: user.name, email: user.email, role: 'user' }
    });
  })
  .all(handleOtherMethods('OPTIONS, POST'));

apiRoutes.route('/auth/login')
  .post(requireSameOrigin, requireJson, async (req, res) => {
    const user = await accounts.authenticate(req.body);
    startSession(req, res, 'user', user.id);
    res.set('Cache-Control', 'no-store').json({
      user: { id: user.id, name: user.name, email: user.email, role: 'user' }
    });
  })
  .all(handleOtherMethods('OPTIONS, POST'));

apiRoutes.get('/validation', (req, res) => res.json(validationSettings));

apiRoutes.route('/rooms/:id/bookings')
  .get(listRoomBookings)
  .all(handleOtherMethods('GET, HEAD, OPTIONS'));
apiRoutes.route('/users/:id/bookings')
  .get(listUserBookings)
  .all(handleOtherMethods('GET, HEAD, OPTIONS'));
apiRoutes.route('/bookings/:id/cancel')
  .post(requireWriteAccess('bookings'), cancelBooking)
  .all(handleOtherMethods('OPTIONS, POST'));
apiRoutes.use('/rooms', crudRoutes('rooms', createCrudController('rooms', rooms, validateRoom, checkRoomDeletion)));
apiRoutes.use('/users', crudRoutes('users', createCrudController('users', users, validateUser, checkUserDeletion)));
apiRoutes.use('/bookings', crudRoutes('bookings', createCrudController('bookings', bookings, validateBooking)));

module.exports = apiRoutes;
