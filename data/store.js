const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const lockfile = require('proper-lockfile');
const { ApiError, notFound } = require('../middlewares/apiErrors');
const fileLogger = require('../utils/fileLogger');

const seedRooms = [
  {
    id: 1,
    name: 'Переговорная «Альфа»',
    roomNumber: '101',
    location: 'Главный корпус',
    floor: 1,
    capacity: 12,
    description: 'Просторная комната для встреч команды и презентаций.'
  },
  {
    id: 2,
    name: 'Переговорная «Бета»',
    roomNumber: '204',
    location: 'Главный корпус',
    floor: 2,
    capacity: 6,
    description: 'Небольшая переговорная для рабочих обсуждений.'
  },
  {
    id: 3,
    name: 'Комната «Гамма»',
    roomNumber: '305',
    location: 'Учебный корпус',
    floor: 3,
    capacity: 20,
    description: 'Комната для семинаров, совместной работы и больших встреч.'
  }
];

const seedUsers = [
  { id: 1, name: 'Анна Волкова', email: 'anna@example.com' }
];

const seedBookings = [
  {
    id: 1,
    roomId: 1,
    userId: 1,
    startsAt: '2030-01-15T09:00:00.000Z',
    endsAt: '2030-01-15T10:00:00.000Z',
    status: 'active'
  }
];

const resourceNames = ['rooms', 'users', 'bookings'];
const storePath = path.resolve(process.env.BOOKING_STORE_PATH || path.join(__dirname, 'store.json'));

function seedState() {
  return {
    rooms: seedRooms.map(record => ({ ...record, revision: 0 })),
    users: seedUsers.map(record => ({ ...record, revision: 0 })),
    bookings: seedBookings.map(record => ({ ...record, revision: 0 })),
    accounts: [],
    nextIds: { rooms: 4, users: 2, bookings: 2 },
    archive: []
  };
}

function readSnapshot() {
  try {
    return fs.readFileSync(storePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

let lastSnapshot = readSnapshot();

function loadState() {
  if (lastSnapshot === null) return seedState();
  const saved = JSON.parse(lastSnapshot);
  if (!saved || !Array.isArray(saved.archive) || !saved.nextIds) {
    throw new Error('Некорректная структура хранилища.');
  }
  for (const event of saved.archive) {
    if (!event || !resourceNames.includes(event.resource) ||
        !Number.isSafeInteger(event.recordId) || event.recordId < 1 ||
        typeof event.archiveId !== 'string' || typeof event.timestamp !== 'string' ||
        !['update', 'delete', 'cancel', 'conflict'].includes(event.operation)) {
      throw new Error('Некорректное событие архива.');
    }
  }
  for (const resource of resourceNames) {
    const records = saved[resource];
    if (!Array.isArray(records)) throw new Error('Нет коллекции ' + resource);
    const ids = new Set();
    for (const record of records) {
      if (!record || !Number.isSafeInteger(record.id) || record.id < 1 ||
          !Number.isSafeInteger(record.revision) || record.revision < 0 ||
          ids.has(record.id)) {
        throw new Error('Некорректная запись в коллекции ' + resource);
      }
      ids.add(record.id);
    }
    const highestArchivedId = saved.archive.reduce((highest, event) =>
      event.resource === resource ? Math.max(highest, event.recordId) : highest, 0);
    const highestId = records.reduce((highest, record) => Math.max(highest, record.id), highestArchivedId);
    if (!Number.isSafeInteger(saved.nextIds[resource]) || saved.nextIds[resource] <= highestId) {
      throw new Error('Некорректный счётчик ID ' + resource);
    }
  }
  // Снимки предыдущей версии не содержали учётных записей.
  if (saved.accounts === undefined) saved.accounts = [];
  if (!Array.isArray(saved.accounts)) throw new Error('Некорректный список учётных записей.');
  const accountIds = new Set();
  for (const account of saved.accounts) {
    if (!account || !Number.isSafeInteger(account.userId) || accountIds.has(account.userId) ||
        !saved.users.some(user => user.id === account.userId && user.email === account.email) ||
        typeof account.credentialHash !== 'string' ||
        !/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(account.credentialHash)) {
      throw new Error('Некорректная учётная запись.');
    }
    accountIds.add(account.userId);
  }
  return saved;
}

let state = loadState();

function verifySnapshot() {
  if (readSnapshot() !== lastSnapshot) {
    throw new Error('Файл хранилища был изменён или удалён вне процесса. Проверьте файл и перезапустите сервер.');
  }
}

// Проверка, изменение массива, запись архива и сохранение выполняются
// синхронно в одном обработчике. При ошибке записи состояние не заменяется.
function commit(nextState) {
  const temporary = storePath + '.' + randomUUID() + '.tmp';
  const payload = JSON.stringify(nextState, null, 2) + '\n';
  let release;
  try {
    release = lockfile.lockSync(storePath, { realpath: false, stale: 60000 });
  } catch (error) {
    if (error.code === 'ELOCKED') throw new ApiError(503, 'storage_busy', 'Хранилище занято. Повторите запрос позже.');
    throw error;
  }
  let descriptor;
  try {
    verifySnapshot();
    descriptor = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(descriptor, payload);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temporary, storePath);
    state = nextState;
    lastSnapshot = payload;
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    try { fs.unlinkSync(temporary); } catch { /* Файл мог не создаться. */ }
    throw error;
  } finally {
    try { release(); } catch (error) { fileLogger.error('Не удалось снять блокировку хранилища:', error.message); }
  }
}

function archiveEvent(resource, recordId, operation, actor, fields) {
  return {
    archiveId: randomUUID(), resource, recordId, operation, actor,
    timestamp: new Date().toISOString(), ...fields
  };
}

function createCollection(resource) {
  return {
    list() {
      verifySnapshot();
      return structuredClone(state[resource]);
    },
    get(id) {
      verifySnapshot();
      return structuredClone(state[resource].find(record => record.id === id));
    },
    history(id) {
      verifySnapshot();
      return structuredClone(state.archive.filter(event =>
        event.resource === resource && (id === undefined || event.recordId === id)
      ).reverse());
    },
    assertRevision(id, expected, operation, actor, attempted = null) {
      const current = this.get(id);
      if (!current) {
        const deletion = this.history(id).find(event => event.operation === 'delete');
        if (!deletion || operation === 'delete') throw notFound();
      }
      if (!current || current.revision !== expected) {
        const base = this.history(id).flatMap(event => [event.before, event.after])
          .find(record => record?.revision === expected) || null;
        const event = archiveEvent(resource, id, 'conflict', actor, {
          attemptedOperation: operation, expectedRevision: expected,
          base, current: current || null, attempted
        });
        commit({ ...state, archive: [...state.archive, event] });
        throw new ApiError(409, 'stale_revision',
          current ? 'Запись уже изменена. Ваш запрос сохранён в архиве.' :
            'Запись уже удалена. Ваш запрос сохранён в архиве.',
          { archiveId: event.archiveId, expectedRevision: expected, base, current: current || null, attempted });
      }
      return current;
    },
    create(values) {
      const id = state.nextIds[resource];
      if (id >= Number.MAX_SAFE_INTEGER) throw new Error('Исчерпаны идентификаторы.');
      const record = { ...values, id, revision: 0 };
      commit({
        ...state, [resource]: [...state[resource], record],
        nextIds: { ...state.nextIds, [resource]: id + 1 }
      });
      return structuredClone(record);
    },
    replace(id, values, current, actor, operation = 'update') {
      if (resource === 'users' && values.email !== current.email &&
          state.accounts.some(account => account.userId === id)) {
        throw new ApiError(409, 'conflict', 'Нельзя изменить почту зарегистрированной учётной записи через CRUD.');
      }
      const candidate = { ...values, id, revision: current.revision };
      if (isDeepStrictEqual(current, candidate)) return current;
      if (current.revision >= Number.MAX_SAFE_INTEGER) throw new Error('Исчерпаны версии записи.');
      const record = { ...candidate, revision: current.revision + 1 };
      const event = archiveEvent(resource, id, operation, actor, { before: current, after: record });
      commit({
        ...state,
        [resource]: state[resource].map(item => item.id === id ? record : item),
        archive: [...state.archive, event]
      });
      return structuredClone(record);
    },
    remove(id, current, actor) {
      const event = archiveEvent(resource, id, 'delete', actor, { before: current, after: null });
      commit({
        ...state,
        [resource]: state[resource].filter(item => item.id !== id),
        accounts: resource === 'users' ? state.accounts.filter(account => account.userId !== id) : state.accounts,
        archive: [...state.archive, event]
      });
    }
  };
}

const rooms = createCollection('rooms');
const users = createCollection('users');
const bookings = createCollection('bookings');

function registerAccount(email, credentialHash) {
  verifySnapshot();
  if (state.users.some(user => user.email === email)) {
    throw new ApiError(409, 'conflict', 'Такая почта уже зарегистрирована.');
  }
  const id = state.nextIds.users;
  if (id >= Number.MAX_SAFE_INTEGER) throw new Error('Исчерпаны идентификаторы.');
  const user = { id, name: email.split('@')[0], email, revision: 0 };
  // Пользователь и его секретные данные записываются одним атомарным снимком.
  commit({
    ...state,
    users: [...state.users, user],
    accounts: [...state.accounts, { userId: id, email, credentialHash }],
    nextIds: { ...state.nextIds, users: id + 1 }
  });
  return structuredClone(user);
}

function findAccount(email) {
  verifySnapshot();
  return structuredClone(state.accounts.find(account => account.email === email));
}

function getRegisteredUser(id) {
  verifySnapshot();
  if (!state.accounts.some(account => account.userId === id)) return undefined;
  return users.get(id);
}

function roomNumberInUse(roomNumber, exceptId) {
  return rooms.list().some(room => room.roomNumber === roomNumber && room.id !== exceptId);
}

function hasRoomBookings(roomId) {
  return bookings.list().some(booking => booking.roomId === roomId);
}

module.exports = { rooms, users, bookings, roomNumberInUse, hasRoomBookings, registerAccount, findAccount, getRegisteredUser };
