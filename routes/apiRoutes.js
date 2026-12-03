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
  if (req.is('application/json') === false) {
    return next(new ApiError(415, 'unsupported_media_type', 'Укажите Content-Type: application/json.'));
  }
  return parseJson(req, res, next);
}

function crudRoutes(controller) {
  const router = express.Router();

  router.get('/', controller.list);
  router.post('/', requireApiToken, requireJson, controller.create);
  router.get('/:id', controller.get);
  router.put('/:id', requireApiToken, requireJson, controller.replace);
  router.patch('/:id', requireApiToken, requireJson, controller.patch);
  router.delete('/:id', requireApiToken, controller.remove);

  return router;
}

const apiRoutes = express.Router();

apiRoutes.get('/rooms/:id/bookings', listRoomBookings);
apiRoutes.post('/bookings/:id/cancel', requireApiToken, cancelBooking);
apiRoutes.use('/rooms', crudRoutes(createCrudController(rooms, validateRoom, checkRoomDeletion)));
apiRoutes.use('/users', crudRoutes(createCrudController(users, validateUser, checkUserDeletion)));
apiRoutes.use('/bookings', crudRoutes(createCrudController(bookings, validateBooking)));

module.exports = apiRoutes;
