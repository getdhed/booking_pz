const { rooms, users, bookings, hasRoomBookings, readStore, writeStore } = require('../data/store');
const { isValidId } = require('../validation/apiResources');
const { notFound, validationError, conflict } = require('../middlewares/apiErrors');
const { queryList } = require('../validation/listQuery');

function parseId(rawId) {
  const id = Number(rawId);
  if (!/^[1-9]\d*$/.test(rawId) || !isValidId(id)) {
    throw validationError(['id: требуется положительное целое число.']);
  }
  return id;
}

function findRecord(collection, rawId) {
  const record = collection.get(parseId(rawId));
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

function parseRevision(value, fromQuery = false) {
  if (fromQuery && typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)) {
    value = Number(value);
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw validationError(['revision: укажите текущий номер версии записи (целое число от 0).']);
  }
  return value;
}

function readUpdate(req) {
  const { revision, ...values } = readBody(req);
  if (!Object.keys(values).length) {
    throw validationError(['Укажите хотя бы одно изменяемое поле.']);
  }
  return { revision: parseRevision(revision), values };
}

function createCrudController(resource, collection, validate, beforeDelete) {
  return {
    async list(req, res) {
      const records = await readStore(() => collection.list());
      if (!Object.keys(req.query).length) return res.json(records);
      res.json(queryList(records, resource, req.query));
    },
    async get(req, res) {
      res.json(await readStore(() => findRecord(collection, req.params.id)));
    },
    async create(req, res) {
      const record = await writeStore(() => collection.create(validate(readBody(req))));
      res.status(201).location(req.baseUrl + '/' + record.id).json(record);
    },
    async replace(req, res) {
      const id = parseId(req.params.id);
      const { revision, values } = readUpdate(req);
      const record = await writeStore(() => {
        const current = collection.assertRevision(id, revision, 'put', req.actorRole, values);
        return collection.replace(id, validate(values, id), current, req.actorRole);
      });
      res.json(record);
    },
    async patch(req, res) {
      const id = parseId(req.params.id);
      const { revision, values } = readUpdate(req);
      const record = await writeStore(() => {
        const current = collection.assertRevision(id, revision, 'patch', req.actorRole, values);
        const { id: ignoredId, revision: ignoredRevision, ...fields } = current;
        return collection.replace(id, validate({ ...fields, ...values }, id), current, req.actorRole);
      });
      res.json(record);
    },
    async remove(req, res) {
      const id = parseId(req.params.id);
      const revision = parseRevision(req.query.revision, true);
      await writeStore(() => {
        const current = collection.assertRevision(id, revision, 'delete', req.actorRole);
        beforeDelete?.(id);
        collection.remove(id, current, req.actorRole);
      });
      res.status(204).end();
    },
    async history(req, res) {
      const id = req.params.id === undefined ? undefined : parseId(req.params.id);
      const events = await readStore(() => {
        const history = collection.history(id);
        if (id !== undefined && !history.length && !collection.get(id)) throw notFound();
        return history;
      });
      res.json(events);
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

async function listRoomBookings(req, res) {
  const records = await readStore(() => {
    const room = findRecord(rooms, req.params.id);
    return bookings.list().filter(booking => booking.roomId === room.id);
  });
  res.json(records);
}

async function listUserBookings(req, res) {
  const records = await readStore(() => {
    const user = findRecord(users, req.params.id);
    return bookings.list().filter(booking => booking.userId === user.id);
  });
  res.json(records);
}

async function cancelBooking(req, res) {
  const id = parseId(req.params.id);
  const revision = parseRevision(req.query.revision, true);
  const record = await writeStore(() => {
    const current = bookings.assertRevision(id, revision, 'cancel', req.actorRole, { status: 'cancelled' });
    const { id: ignoredId, revision: ignoredRevision, ...booking } = current;
    return bookings.replace(id, { ...booking, status: 'cancelled' }, current, req.actorRole, 'cancel');
  });
  res.json(record);
}

module.exports = {
  createCrudController, checkRoomDeletion, checkUserDeletion, listRoomBookings, listUserBookings, cancelBooking, parseId, parseRevision
};
