const { domainToASCII } = require('node:url');
const { isDeepStrictEqual } = require('node:util');
const roomSettings = require('../config/validationSettings').room;
const validateWebRoom = require('./webRoom');
const { rooms, users, bookings, roomNumberInUse } = require('../data/store');
const { conflict, validationError } = require('../middlewares/apiErrors');

const bookingStatuses = ['active', 'cancelled'];

function isValidId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function checkFields(body, allowedFields) {
  const unknownFields = Object.keys(body).filter(field => !allowedFields.includes(field));
  if (unknownFields.length) {
    throw validationError(unknownFields.map(field => 'Неизвестное поле: ' + field + '.'));
  }
}

function validateRoom(body, id) {
  checkFields(body, Object.keys(roomSettings));

  const errors = [];
  for (const [field, rules] of Object.entries(roomSettings)) {
    if (Object.hasOwn(body, field)) {
      const value = body[field];
      const optionalNull = !rules.required && value === null;
      if ('min' in rules && !optionalNull && !Number.isSafeInteger(value)) {
        errors.push(field + ': требуется целое число.');
      }
      if ('minLength' in rules && typeof value !== 'string') {
        errors.push(field + ': требуется строка.');
      }
    }
  }
  if (errors.length) {
    throw validationError(errors);
  }

  const result = validateWebRoom(body);
  if (result.errors.length) {
    throw validationError(result.errors);
  }
  if (roomNumberInUse(result.room.roomNumber, id)) {
    throw conflict('Комната с таким номером уже существует.');
  }

  return result.room;
}

function normalizeEmail(value) {
  if (typeof value !== 'string') {
    return null;
  }

  const [local, domain, extra] = value.trim().toLowerCase().split('@');
  if (!local || !domain || extra !== undefined || Buffer.byteLength(local) > 64 ||
      !local.split('.').every(part => /^[\p{L}\p{M}\p{N}!#$%&'*+/=?^_\x60{|}~-]+$/u.test(part)) ||
      !/^[\p{L}\p{M}\p{N}.-]+$/u.test(domain)) {
    return null;
  }

  const asciiDomain = domainToASCII(domain);
  const labels = asciiDomain.split('.');
  if (labels.length < 2 || !/[a-z]/.test(labels.at(-1)) ||
      !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    return null;
  }

  const email = local + '@' + asciiDomain;
  return Buffer.byteLength(email) <= 254 ? email : null;
}

function validateUser(body, id) {
  checkFields(body, ['name', 'email']);

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = normalizeEmail(body.email);
  const errors = [];

  if (name.length < 1 || name.length > 100) {
    errors.push('name: требуется строка длиной от 1 до 100 символов.');
  }
  if (!email) {
    errors.push('email: требуется корректный адрес длиной до 254 байт.');
  }
  if (errors.length) {
    throw validationError(errors);
  }
  if (users.list().some(user => user.id !== id && user.email === email)) {
    throw conflict('Пользователь с таким email уже существует.');
  }

  return { name, email };
}

function normalizeDateTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) {
    return null;
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    return null;
  }

  const canonical = value.length === 20 ? value.replace('Z', '.000Z') : value;
  return new Date(timestamp).toISOString() === canonical ? canonical : null;
}

function validateBooking(body, id) {
  checkFields(body, ['roomId', 'userId', 'startsAt', 'endsAt', 'status']);

  const { roomId, userId, status = 'active' } = body;
  const startsAt = normalizeDateTime(body.startsAt);
  const endsAt = normalizeDateTime(body.endsAt);
  const errors = [];

  if (!isValidId(roomId) || !rooms.get(roomId)) {
    errors.push('roomId: требуется ID существующей комнаты.');
  }
  if (!isValidId(userId) || !users.get(userId)) {
    errors.push('userId: требуется ID существующего пользователя.');
  }
  if (!startsAt || !endsAt) {
    errors.push('startsAt и endsAt: требуются дата и время в UTC с суффиксом Z.');
  } else if (startsAt >= endsAt) {
    errors.push('endsAt должно быть позже startsAt.');
  }
  if (!bookingStatuses.includes(status)) {
    errors.push('status: допустимые значения active и cancelled.');
  }
  if (errors.length) {
    throw validationError(errors);
  }

  if (status === 'active' && bookings.list().some(booking =>
    booking.id !== id &&
    booking.roomId === roomId &&
    booking.status === 'active' &&
    startsAt < booking.endsAt &&
    endsAt > booking.startsAt
  )) {
    throw conflict('Комната уже занята в выбранное время.');
  }

  return { roomId, userId, startsAt, endsAt, status };
}

function validateStoredResources() {
  for (const [collection, validate] of [
    [rooms, validateRoom], [users, validateUser], [bookings, validateBooking]
  ]) {
    for (const { id, revision, ...values } of collection.list()) {
      try {
        if (!isDeepStrictEqual(values, validate(values, id))) throw new Error('Поля записи не нормализованы.');
      } catch (error) {
        throw new Error('Некорректная запись хранилища ID ' + id + ': ' + error.message, { cause: error });
      }
    }
  }
}

module.exports = { isValidId, normalizeEmail, validateRoom, validateUser, validateBooking, validateStoredResources };
