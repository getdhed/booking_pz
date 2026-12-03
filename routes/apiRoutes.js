const express = require('express');
const { rooms, users, bookings } = require('../data/store');
const { validateRoom, validateUser, validateBooking } = require('../validation/apiResources');
const requireApiToken = require('../middlewares/apiAuth');
const { ApiError } = require('../middlewares/apiErrors');
const {
  createCrudController, checkRoomDeletion, checkUserDeletion, listRoomBookings, cancelBooking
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

function crudRoutes(controller) {
  const router = express.Router();

  router.route('/')
    .get(controller.list)
    .post(requireApiToken, requireJson, controller.create)
    .all(handleOtherMethods('GET, HEAD, OPTIONS, POST'));

  router.route('/:id')
    .get(controller.get)
    .put(requireApiToken, requireJson, controller.replace)
    .patch(requireApiToken, requireJson, controller.patch)
    .delete(requireApiToken, controller.remove)
    .all(handleOtherMethods('DELETE, GET, HEAD, OPTIONS, PATCH, PUT'));

  return router;
}

const apiRoutes = express.Router();

apiRoutes.route('/rooms/:id/bookings')
  .get(listRoomBookings)
  .all(handleOtherMethods('GET, HEAD, OPTIONS'));
apiRoutes.route('/bookings/:id/cancel')
  .post(requireApiToken, cancelBooking)
  .all(handleOtherMethods('OPTIONS, POST'));
apiRoutes.use('/rooms', crudRoutes(createCrudController(rooms, validateRoom, checkRoomDeletion)));
apiRoutes.use('/users', crudRoutes(createCrudController(users, validateUser, checkUserDeletion)));
apiRoutes.use('/bookings', crudRoutes(createCrudController(bookings, validateBooking)));

module.exports = apiRoutes;
