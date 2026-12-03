const { rooms, bookings, hasRoomBookings } = require('../data/store');
const { isValidId } = require('../validation/apiResources');
const { notFound, validationError, conflict } = require('../middlewares/apiErrors');

function findRecord(collection, rawId) {
  const id = Number(rawId);
  if (!/^[1-9]\d*$/.test(rawId) || !isValidId(id)) {
    throw validationError(['id: требуется положительное целое число.']);
  }

  const record = collection.get(id);
  if (!record) {
    throw notFound();
  }

  return record;
}

function readBody(req) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
      Object.keys(req.body).length === 0) {
    throw validationError(['Тело запроса должно быть непустым объектом JSON.']);
  }
  return req.body;
}

function createCrudController(collection, validate, beforeDelete) {
  return {
    list(req, res) {
      res.json(collection.list());
    },
    get(req, res) {
      res.json(findRecord(collection, req.params.id));
    },
    create(req, res) {
      const record = collection.create(validate(readBody(req)));
      res.status(201).location(req.baseUrl + '/' + record.id).json(record);
    },
    replace(req, res) {
      const { id } = findRecord(collection, req.params.id);
      res.json(collection.replace(id, validate(readBody(req), id)));
    },
    patch(req, res) {
      const { id, ...current } = findRecord(collection, req.params.id);
      const values = validate({ ...current, ...readBody(req) }, id);
      res.json(collection.replace(id, values));
    },
    remove(req, res) {
      const { id } = findRecord(collection, req.params.id);
      beforeDelete?.(id);
      collection.remove(id);
      res.status(204).end();
    }
  };
}

function checkRoomDeletion(id) {
  if (hasRoomBookings(id)) {
    throw conflict('У комнаты есть бронирования.');
  }
}

function checkUserDeletion(id) {
  if (bookings.list().some(booking => booking.userId === id)) {
    throw conflict('У пользователя есть бронирования.');
  }
}

function listRoomBookings(req, res) {
  const room = findRecord(rooms, req.params.id);
  res.json(bookings.list().filter(booking => booking.roomId === room.id));
}

function cancelBooking(req, res) {
  const { id, ...booking } = findRecord(bookings, req.params.id);
  res.json(bookings.replace(id, { ...booking, status: 'cancelled' }));
}

module.exports = {
  createCrudController, checkRoomDeletion, checkUserDeletion, listRoomBookings, cancelBooking
};
