const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, mock, test } = require('node:test');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const testSchema = 'pz23_test_' + randomUUID().replaceAll('-', '');
process.env.BOOKING_DB_SCHEMA = testSchema;
process.env.RATE_LIMIT_MAX = '1000';
const app = require('../server');
const { pool, quoteIdentifier } = require('../config/database');
const { rooms } = require('../data/store');
const { matchesCredentials } = require('../utils/credentialHash');
const createWriteRateLimit = require('../middlewares/rateLimit');
const fileLogger = require('../utils/fileLogger');

const token = process.env.API_TOKEN || 'pz22-demo';
const superToken = process.env.SUPER_ADMIN_API_TOKEN || 'pz22-super-demo';
const room = { name: 'Переговорная', roomNumber: 'TEST', location: 'Корпус', floor: 1, capacity: 10 };
const user = { name: 'Пользователь', email: 'test@example.com' };
const booking = { roomId: 1, userId: 1, startsAt: '2035-06-15T10:00:00Z', endsAt: '2035-06-15T11:00:00Z' };
let server;
let siteUrl;
let baseUrl;

before(async () => {
  mock.method(fileLogger, 'log', () => {});
  await app.prepareDatabase({ importLegacy: false });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  siteUrl = 'http://127.0.0.1:' + server.address().port;
  baseUrl = siteUrl + '/api';
});

after(async () => {
  if (server?.listening) {
    await new Promise(resolve => server.close(resolve));
  }
  mock.restoreAll();
  try {
    await pool.query('DROP SCHEMA IF EXISTS ' + quoteIdentifier(testSchema) + ' CASCADE');
  } finally {
    await pool.end();
  }
});

async function request(method, path, expected, options = {}) {
  const { raw, authenticated = true, credential = path.startsWith('/users') ? superToken : token } = options;
  let { json } = options;
  const headers = {};
  if (authenticated) headers.Authorization = 'Bearer ' + credential;
  // Старые сценарии CRUD отправляют текущую версию по умолчанию.
  // Гонки и ошибки версий задают её явно.
  if (!options.noRevision && /^\/(rooms|users|bookings)\/\d+(\/cancel)?$/.test(path) &&
      (['PUT', 'PATCH', 'DELETE'].includes(method) || path.endsWith('/cancel'))) {
    const recordPath = path.replace(/\/cancel$/, '');
    const read = await fetch(baseUrl + recordPath);
    const version = read.ok ? (await read.json()).revision : 0;
    if (['PUT', 'PATCH'].includes(method) && json) {
      json = { revision: version, ...json };
    } else if (method === 'DELETE' || path.endsWith('/cancel')) {
      path += '?revision=' + version;
    }
  }
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(baseUrl + path, {
    method,
    headers: { ...headers, ...options.headers },
    body: raw ?? JSON.stringify(json)
  });
  const text = await response.text();
  const jsonResponse = response.headers.get('content-type')?.includes('application/json');
  const body = text && jsonResponse ? JSON.parse(text) : text;

  assert.equal(response.status, expected, method + ' ' + path + ' → ' + text);
  if (expected >= 400) {
    assert.ok(body.error?.code);
    assert.ok(body.error?.message);
  }

  return { body, headers: response.headers };
}

async function login(role, credential, session) {
  const response = await fetch(siteUrl + '/login/' + role, {
    method: 'POST',
    headers: session ? { Cookie: session } : undefined,
    body: new URLSearchParams(role === 'user' ? credential : credential ? { token: credential } : {}),
    redirect: 'manual'
  });
  assert.equal(response.status, 303);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /^pz23_session=/);
  assert.match(cookie, /HttpOnly/);
  return cookie.split(';')[0];
}

test('Только токен супер-администратора разрешает менять пользователей', async () => {
  await request('GET', '/users', 200, { authenticated: false });
  const denied = await request('POST', '/users', 403, { credential: token, json: user });
  assert.equal(denied.body.error.code, 'forbidden');
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    await request(method, '/users/1', 403, { credential: token });
  }
  await request('POST', '/users', 401, { authenticated: false, json: user });
  const { body: created } = await request('POST', '/users', 201, { credential: superToken, json: user });
  await request('DELETE', '/users/' + created.id, 204, { credential: superToken });

  const { body: createdRoom } = await request('POST', '/rooms', 201, { credential: superToken, json: room });
  await request('DELETE', '/rooms/' + createdRoom.id, 204, { credential: superToken });
});

test('Права на сайте определяются ролью сессии, смена роли и выход закрывают старую сессию', async () => {
  const page = await fetch(siteUrl + '/login');
  assert.match(await page.text(), /Супер-администратор/);
  const guest = { authenticated: false };
  const credentials = { email: 'web-session@example.com', password: 'TestPass123' };
  const registered = await request('POST', '/auth/register', 201, { ...guest, json: credentials });
  const userCookie = await login('user', credentials);
  const viewer = { ...guest, headers: { Cookie: userCookie } };
  await request('GET', '/bookings', 200, viewer);
  await request('POST', '/bookings/1/cancel', 403, viewer);
  await request('POST', '/rooms', 403, { ...viewer, json: room });
  await request('POST', '/users', 403, { ...viewer, json: user });

  const adminCookie = await login('admin', token, userCookie);
  const admin = { ...guest, headers: { Cookie: adminCookie } };
  await request('POST', '/users', 403, { ...admin, json: user });
  const { body: createdRoom } = await request('POST', '/rooms', 201, { ...admin, json: room });
  await request('DELETE', '/rooms/' + createdRoom.id, 204, admin);

  const superCookie = await login('superadmin', superToken, adminCookie);
  const superAdmin = { ...guest, headers: { Cookie: superCookie } };
  await request('POST', '/rooms', 401, { ...admin, json: room });
  const form = await fetch(siteUrl + '/add', { headers: superAdmin.headers, redirect: 'manual' });
  assert.equal(form.status, 200);
  const { body: createdUser } = await request('POST', '/users', 201, { ...superAdmin, json: user });
  await request('PATCH', '/users/' + createdUser.id, 200, { ...superAdmin, json: { name: 'Новое имя' } });
  await request('DELETE', '/users/' + createdUser.id, 204, superAdmin);

  const logout = await fetch(siteUrl + '/logout', {
    method: 'POST', headers: superAdmin.headers, redirect: 'manual'
  });
  assert.equal(logout.status, 303);
  await request('POST', '/users', 401, { ...superAdmin, json: user });
  await request('DELETE', '/users/' + registered.body.user.id, 204, { credential: superToken });
});

test('React-сессия открывается через API, учитывает роль и закрывается при выходе', async () => {
  const guest = { authenticated: false };
  const initial = await request('GET', '/session', 200, guest);
  assert.equal(initial.body.user, null);
  assert.deepEqual(initial.body.loginOptions.map(option => option.role), ['admin', 'superadmin']);
  await request('POST', '/session', 400, { ...guest, json: { role: 'unknown' } });
  await request('POST', '/session', 400, { ...guest, json: { role: 'user' } });
  await request('POST', '/session', 403, {
    ...guest, json: { role: 'user' }, headers: { Origin: 'https://other.example' }
  });

  const credentials = { email: 'react-session@example.com', password: 'Pass12345' };
  const registered = await request('POST', '/auth/register', 201, { ...guest, json: credentials });
  const loggedIn = await request('POST', '/auth/login', 200, { ...guest, json: credentials });
  const userCookie = loggedIn.headers.get('set-cookie').split(';')[0];
  assert.match(userCookie, /^pz23_session=/);
  assert.equal(loggedIn.body.user.role, 'user');
  assert.equal(loggedIn.body.user.email, credentials.email);
  const viewer = { ...guest, headers: { Cookie: userCookie } };
  assert.equal((await request('GET', '/session', 200, viewer)).body.user.role, 'user');
  await request('POST', '/rooms', 403, { ...viewer, json: room });

  const admin = await request('POST', '/session', 200, {
    ...viewer, json: { role: 'admin', token }
  });
  const adminCookie = admin.headers.get('set-cookie').split(';')[0];
  const administrator = { ...guest, headers: { Cookie: adminCookie } };
  assert.equal(admin.body.user.role, 'admin');
  assert.equal((await request('GET', '/session', 200, viewer)).body.user, null);
  const created = await request('POST', '/rooms', 201, { ...administrator, json: room });
  await request('DELETE', '/rooms/' + created.body.id, 204, administrator);
  await request('DELETE', '/session', 204, administrator);
  assert.equal((await request('GET', '/session', 200, administrator)).body.user, null);
  await request('POST', '/rooms', 401, { ...administrator, json: room });
  assert.ok((await request('GET', '/validation', 200, guest)).body.room.capacity.max);
  await request('DELETE', '/users/' + registered.body.user.id, 204, { credential: superToken });
});

test('Регистрация сохраняет совместный хэш, отклоняет дубликаты и проверяет пароль', async () => {
  const guest = { authenticated: false };
  const credentials = { email: 'new-account@example.com', password: 'NewPassword123' };
  await request('POST', '/auth/register', 400, { ...guest, json: { ...credentials, email: 'bad' } });
  await request('POST', '/auth/register', 400, { ...guest, json: { ...credentials, password: 'short' } });
  await request('POST', '/auth/register', 403, {
    ...guest, json: credentials, headers: { Origin: 'https://other.example' }
  });
  const responses = await Promise.all([201, 409].map(() => fetch(baseUrl + '/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials)
  })));
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  const created = await responses.find(response => response.status === 201).json();
  await request('POST', '/auth/register', 409, { ...guest, json: { ...credentials, email: ' NEW-ACCOUNT@EXAMPLE.COM ' } });
  await request('POST', '/auth/register', 409, { ...guest, json: { ...credentials, email: 'anna@example.com' } });
  const recordPath = '/users/' + created.user.id;
  const publicUser = (await request('GET', recordPath, 200, guest)).body;
  assert.equal(publicUser.email, credentials.email);
  assert.equal(publicUser.credentialHash, undefined);
  const { rows: [account] } = await pool.query('SELECT email, credential_hash FROM accounts WHERE user_id = $1', [created.user.id]);
  assert.equal(account.email, credentials.email);
  assert.match(account.credential_hash, /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.ok(matchesCredentials(credentials.email, credentials.password, account.credential_hash));
  assert.equal(matchesCredentials('other-account@example.com', credentials.password, account.credential_hash), false);
  await request('POST', '/auth/login', 401, { ...guest, json: { ...credentials, password: 'Wrong1234' } });
  await request('POST', '/auth/login', 401, { ...guest, json: { ...credentials, email: 'absent@example.com' } });
  const restarted = execFileSync(process.execPath, ['-e',
    'const { authenticate } = require("./data/accounts"); const { pool } = require("./config/database"); ' +
      'authenticate(JSON.parse(process.argv[1])).then(user => console.log(JSON.stringify(user))).finally(() => pool.end());',
    JSON.stringify(credentials)], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  assert.equal(JSON.parse(restarted).id, created.user.id);
  const loggedIn = await request('POST', '/auth/login', 200, { ...guest, json: credentials });
  const session = { ...guest, headers: { Cookie: loggedIn.headers.get('set-cookie').split(';')[0] } };
  assert.equal((await request('GET', '/session', 200, session)).body.user.id, created.user.id);
  await request('POST', '/rooms', 403, { ...session, json: room });
  await request('PATCH', recordPath, 409, { credential: superToken, json: { email: 'changed@example.com' } });
  await request('DELETE', recordPath, 204, { credential: superToken });
  assert.equal((await request('GET', '/session', 200, session)).body.user, null);
  await request('POST', '/auth/login', 401, { ...guest, json: credentials });
  assert.equal((await pool.query('SELECT 1 FROM accounts WHERE user_id = $1', [created.user.id])).rowCount, 0);
});

for (const [resource, initial, changes, invalid] of [
  ['/rooms', room, { capacity: 20 }, { capacity: '20' }],
  ['/users', user, { name: 'Новое имя' }, { email: 'invalid' }],
  ['/bookings', booking, { endsAt: '2035-06-15T12:00:00.000Z' }, { roomId: '1' }]
]) {
  test(resource + ' — CRUD, ответ после удаления и сохранность остальных записей', async () => {
    const { body: originalList } = await request('GET', resource, 200);
    const { body: created, headers } = await request('POST', resource, 201, { json: initial });
    const path = resource + '/' + created.id;
    assert.equal(headers.get('location'), '/api' + path);
    assert.deepEqual((await request('GET', path, 200)).body, created);

    await request('PUT', path, 400, { json: changes });
    await request('PATCH', path, 400, { json: invalid });
    await request('PATCH', path, 400, { json: { id: 1 } });
    assert.deepEqual((await request('GET', path, 200)).body, created);

    const { body: patched } = await request('PATCH', path, 200, { json: changes });
    assert.deepEqual(patched, { ...created, ...changes, revision: 1 });
    assert.deepEqual((await request('PUT', path, 200, { json: initial })).body, { ...created, revision: 2 });
    assert.equal((await request('DELETE', path, 204)).body, '');

    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
      const options = ['PUT', 'PATCH'].includes(method) ? { json: initial } : {};
      const updating = ['PUT', 'PATCH'].includes(method);
      const { body } = await request(method, path, updating ? 409 : 404, options);
      assert.equal(body.error.code, updating ? 'stale_revision' : 'not_found');
    }

    const { body: replacement } = await request('POST', resource, 201, { json: initial });
    assert.ok(replacement.id > created.id);
    await request('GET', path, 404);
    await request('DELETE', resource + '/' + replacement.id, 204);
    assert.deepEqual((await request('GET', resource, 200)).body, originalList);
  });
}

test('Ошибки HTTP, авторизация и формат тела', async () => {
  await request('GET', '/rooms', 200, { authenticated: false });
  const { headers } = await request('POST', '/rooms', 401, { authenticated: false, json: room });
  assert.equal(headers.get('www-authenticate'), 'Bearer');
  await request('POST', '/rooms', 401, { json: room, headers: { Authorization: 'Basic ZGVtbw==' } });
  await request('POST', '/rooms', 400);
  for (const json of [null, [], {}, { ...room, floor: 0 }, { ...room, capacity: 1001 }]) {
    await request('POST', '/rooms', 400, { json });
  }
  await request('POST', '/rooms', 400, { raw: '{"name":', headers: { 'Content-Type': 'application/json' } });
  await request('POST', '/rooms', 413, { json: { ...room, name: 'a'.repeat(17000) } });
  await request('POST', '/rooms', 415, { raw: 'name=room', headers: { 'Content-Type': 'text/plain' } });
  for (const id of ['0', '-1', '1.5', 'abc', '9007199254740992']) {
    await request('GET', '/rooms/' + id, 400);
  }
  await request('GET', '/rooms/9999', 404);
  await request('GET', '/unknown', 404);
});

test('Неподдерживаемые методы, Allow, OPTIONS и HEAD', async () => {
  const { body, headers } = await request('DELETE', '/rooms', 405);
  assert.equal(body.error.code, 'method_not_allowed');
  assert.equal(headers.get('allow'), 'GET, HEAD, OPTIONS, POST');
  const options = await request('OPTIONS', '/rooms/1', 200, { authenticated: false });
  assert.equal(options.headers.get('allow'), 'DELETE, GET, HEAD, OPTIONS, PATCH, PUT');
  assert.equal((await request('HEAD', '/rooms/1', 200)).body, '');
  await request('POST', '/rooms/1', 405, { json: room });
  await request('POST', '/rooms/1/bookings', 405, { json: booking });
  await request('GET', '/bookings/1/cancel', 405);
  await request('DELETE', '/unknown', 404);
});

test('Некорректный email и дубликаты пользователей и комнат', async () => {
  for (const email of ['a..b@example.com', 'a@example..com', 'a@-example.com', 'a@example-.com']) {
    await request('POST', '/users', 400, { json: { ...user, email } });
  }
  await request('POST', '/users', 409, { json: { ...user, email: ' ANNA@EXAMPLE.COM ' } });
  await request('POST', '/rooms', 409, { json: { ...room, roomNumber: ' 101 ' } });

  const { body } = await request('POST', '/users', 201, { json: { ...user, email: 'test@пример.рф' } });
  assert.equal(body.email, 'test@xn--e1afmkfd.xn--p1ai');
  await request('POST', '/users', 409, { json: { ...user, email: body.email } });
  await request('DELETE', '/users/' + body.id, 204);
});

test('Бронирование с некорректными датами и отсутствующими связями', async () => {
  for (const changes of [
    { roomId: 9999 },
    { userId: 9999 },
    { startsAt: '2035-02-29T10:00:00Z' },
    { endsAt: booking.startsAt },
    { endsAt: '2035-06-15T09:00:00Z' },
    { status: 'pending' }
  ]) {
    await request('POST', '/bookings', 400, { json: { ...booking, ...changes } });
  }
  await request('DELETE', '/rooms/1', 409);
  await request('DELETE', '/users/1', 409);
  await request('GET', '/rooms/9999/bookings', 404);
});

test('PUT сбрасывает необязательные поля, а удалённые связи нельзя использовать снова', async () => {
  const { body: createdRoom } = await request('POST', '/rooms', 201, {
    json: { ...room, description: 'Пробное описание' }
  });
  const roomPath = '/rooms/' + createdRoom.id;
  const { body: createdUser } = await request('POST', '/users', 201, { json: user });
  const userPath = '/users/' + createdUser.id;
  assert.equal((await request('PUT', roomPath, 200, { json: room })).body.description, '');

  const bookingBody = { ...booking, roomId: createdRoom.id, userId: createdUser.id, status: 'cancelled' };
  const { body: createdBooking } = await request('POST', '/bookings', 201, { json: bookingBody });
  const bookingPath = '/bookings/' + createdBooking.id;
  assert.equal((await request('PUT', bookingPath, 200, { json: { ...bookingBody, status: undefined } })).body.status,
    'active');
  await request('DELETE', roomPath, 409);
  await request('DELETE', userPath, 409);
  await request('DELETE', bookingPath, 204);
  assert.deepEqual((await request('GET', roomPath + '/bookings', 200)).body, []);
  await request('DELETE', roomPath, 204);
  await request('DELETE', userPath, 204);
  await request('POST', '/bookings', 400, { json: bookingBody });
});

test('Одновременная бронь, отмена и повторное использование интервала', async () => {
  const results = await Promise.all([1, 2].map(() => fetch(baseUrl + '/bookings', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(booking)
  })));
  assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
  const [first, second] = await Promise.all(results.map(response => response.json()));
  const created = first.id ? first : second;
  const path = '/bookings/' + created.id;

  const { body: adjacent } = await request('POST', '/bookings', 201, {
    json: { ...booking, startsAt: booking.endsAt, endsAt: '2035-06-15T12:00:00Z' }
  });
  await request('PATCH', path, 409, { json: { endsAt: '2035-06-15T11:30:00Z' } });
  assert.deepEqual((await request('GET', path, 200)).body, created);
  const { body: cancelled } = await request('POST', path + '/cancel', 200);
  assert.equal(cancelled.status, 'cancelled');
  assert.deepEqual((await request('POST', path + '/cancel', 200)).body, cancelled);

  const { body: successor } = await request('POST', '/bookings', 201, { json: booking });
  await request('PATCH', path, 409, { json: { status: 'active' } });
  const { body: list } = await request('GET', '/rooms/1/bookings', 200);
  assert.ok(list.some(item => item.id === successor.id));
  assert.ok(list.some(item => item.id === created.id && item.status === 'cancelled'));

  for (const { id } of [created, adjacent, successor]) {
    await request('DELETE', '/bookings/' + id, 204);
  }
  await request('POST', path + '/cancel', 409);
});

test('Внутренняя ошибка возвращает безопасный JSON и сервер продолжает отвечать', async t => {
  t.mock.method(fileLogger, 'error', () => {});
  t.mock.method(rooms, 'get', () => {
    throw new Error('Внутренняя ошибка в тесте');
  }, { times: 1 });
  const { body } = await request('GET', '/rooms/1', 500);
  assert.deepEqual(body, { error: { code: 'internal_error', message: 'Внутренняя ошибка сервера.' } });
  await request('GET', '/rooms/1', 200);
});

test('Оптимистическая блокировка всех ресурсов и сохранение отклонённых правок', async () => {
  for (const [resource, initial, changesA, changesB] of [
    ['/rooms', room, { capacity: 22 }, { capacity: 33 }],
    ['/users', user, { name: 'Автор А' }, { name: 'Автор Б' }],
    ['/bookings', booking, { endsAt: '2035-06-15T11:15:00Z' }, { endsAt: '2035-06-15T11:30:00Z' }]
  ]) {
    const { body: created } = await request('POST', resource, 201, { json: initial });
    const recordPath = resource + '/' + created.id;
    await request('PATCH', recordPath, 400, { json: changesA, noRevision: true });
    await request('DELETE', recordPath, 400, { noRevision: true });
    const writes = await Promise.all([changesA, changesB].map(change =>
      fetch(baseUrl + recordPath, {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer ' + (resource === '/users' ? superToken : token),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ...change, revision: 0 })
      })
    ));
    assert.deepEqual(writes.map(result => result.status).sort(), [200, 409]);
    const current = await writes.find(result => result.ok).json();
    const rejected = await writes.find(result => !result.ok).json();
    assert.equal(current.revision, 1);
    assert.equal(rejected.error.code, 'stale_revision');
    assert.deepEqual(rejected.error.details.current, current);
    assert.deepEqual(rejected.error.details.base, created);
    assert.deepEqual((await request('GET', recordPath, 200)).body, current);
    const { body: history } = await request('GET', recordPath + '/history', 200);
    assert.equal(history[0].archiveId, rejected.error.details.archiveId);
    assert.deepEqual(history[1].before, created);
    await request('GET', recordPath + '/history', 401, { authenticated: false });
    if (resource === '/users') await request('GET', recordPath + '/history', 403, { credential: token });

    await request('DELETE', recordPath + '?revision=0', 409);
    assert.deepEqual((await request('GET', recordPath, 200)).body, current);
    if (resource === '/bookings') await request('POST', recordPath + '/cancel?revision=0', 409);
    await request('DELETE', recordPath + '?revision=1', 204);
    const gone = await request('PATCH', recordPath, 409, { json: { ...changesA, revision: 1 }, noRevision: true });
    assert.equal(gone.body.error.details.current, null);
    assert.deepEqual(gone.body.error.details.attempted, changesA);
    const archived = (await request('GET', recordPath + '/history', 200)).body;
    assert.equal(archived[0].operation, 'conflict');
    assert.equal(archived[1].operation, 'delete');
    assert.deepEqual(archived[1].before, current);
  }
});

test('Поиск, фильтрация, сортировка, пагинация и проверка query', async () => {
  const { body } = await request('GET', '/rooms?location=' + encodeURIComponent('Главный корпус') + '&sort=capacity&order=desc&limit=1', 200);
  assert.equal(body.meta.total, 2);
  assert.equal(body.data[0].capacity, 12);
  assert.equal((await request('GET', '/rooms?q=' + encodeURIComponent('альфа'), 200)).body.data[0].id, 1);
  assert.equal((await request('GET', '/bookings?roomId=1&status=active', 200)).body.meta.total, 1);
  assert.equal((await request('GET', '/users/1/bookings', 200)).body[0].id, 1);
  assert.equal((await request('GET', '/users?page=100', 200)).body.data.length, 0);
  for (const query of ['page=0', 'limit=51', 'sort=unknown', 'order=sideway', 'q=a&q=b', 'floor=-1', 'unknown=1']) {
    await request('GET', '/rooms?' + query, 400);
  }
});

test('Одновременное удаление комнаты и создание брони сохраняют целостность связей', async () => {
  const { body: created } = await request('POST', '/rooms', 201, { json: room });
  const roomPath = '/rooms/' + created.id;
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const [deletion, reservation] = await Promise.all([
    fetch(baseUrl + roomPath + '?revision=0', { method: 'DELETE', headers }),
    fetch(baseUrl + '/bookings', { method: 'POST', headers, body: JSON.stringify({ ...booking, roomId: created.id }) })
  ]);
  if (deletion.status === 204) {
    assert.equal(reservation.status, 400);
    await request('GET', roomPath, 404);
  } else {
    assert.equal(deletion.status, 409);
    assert.equal(reservation.status, 201);
    const reserved = await reservation.json();
    assert.equal((await request('GET', roomPath + '/bookings', 200)).body[0].id, reserved.id);
    await request('DELETE', '/bookings/' + reserved.id, 204);
    await request('DELETE', roomPath, 204);
  }
});

test('Swagger описывает операции, а ограничение частоты не блокирует чтение', async () => {
  const docs = await fetch(siteUrl + '/api-docs/');
  assert.equal(docs.status, 200);
  assert.match(await docs.text(), /Swagger UI/);
  const specification = await (await fetch(siteUrl + '/openapi.json')).json();
  for (const resource of ['rooms', 'users', 'bookings']) {
    assert.ok(specification.paths['/' + resource].post);
    for (const method of ['get', 'put', 'patch', 'delete']) {
      assert.ok(specification.paths['/' + resource + '/{id}'][method]);
    }
    assert.ok(specification.paths['/' + resource + '/{id}/history'].get);
  }
  const limit = createWriteRateLimit({ max: 1, windowMs: 20000 });
  const headers = {};
  const response = { set(key, value) { headers[key] = value; } };
  const invoke = method => new Promise(resolve => limit({ method, ip: 'test-ip' }, response, resolve));
  assert.equal(await invoke('PATCH'), undefined);
  const blocked = await invoke('DELETE');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.code, 'rate_limit');
  assert.ok(Number(headers['Retry-After']) > 0);
  assert.equal(await invoke('GET'), undefined);
});

test('Две сессии редактируют комнату, незатронутые поля сохраняются вместе с правками', async () => {
  const { body: created } = await request('POST', '/rooms', 201, { json: room });
  const recordPath = '/rooms/' + created.id;
  const first = await login('admin', token);
  const second = await login('admin', token);
  const editPath = siteUrl + '/item/' + created.id + '/edit';
  for (const cookie of [first, second]) {
    const form = await fetch(editPath, { headers: { Cookie: cookie } });
    assert.equal(form.status, 200);
    assert.match(await form.text(), /name="revision" value="0"/);
  }
  const submit = (cookie, fields) => fetch(editPath, {
    method: 'POST', headers: { Cookie: cookie },
    body: new URLSearchParams({ ...room, description: '', ...fields }),
    redirect: 'manual'
  });
  assert.equal((await submit(first, { capacity: 30, revision: 0 })).status, 303);
  const conflict = await submit(second, { name: 'Правка второго', revision: 0 });
  assert.equal(conflict.status, 409);
  const html = await conflict.text();
  assert.match(html, /Исходные правки в архиве/);
  assert.match(html, /Правка второго/);
  assert.match(html, /value="30"/);
  assert.match(html, /name="revision" value="1"/);
  assert.equal((await submit(second, { name: 'Правка второго', capacity: 30, revision: 1 })).status, 303);
  const merged = (await request('GET', recordPath, 200)).body;
  assert.equal(merged.name, 'Правка второго');
  assert.equal(merged.capacity, 30);
  assert.equal(merged.revision, 2);
  const staleDelete = await fetch(siteUrl + '/item/' + created.id + '/delete', {
    method: 'POST', headers: { Cookie: first }, body: new URLSearchParams({ revision: 1 }), redirect: 'manual'
  });
  assert.equal(staleDelete.status, 409);
  const archive = await fetch(siteUrl + '/archive?roomId=' + created.id, { headers: { Cookie: second } });
  assert.match(await archive.text(), /Отклонённый запрос/);
  await request('DELETE', recordPath + '?revision=2', 204);
});

test('Данные сохраняются между процессами, ошибка записи архива откатывает изменение комнаты', async t => {
  const { body: created } = await request('POST', '/rooms', 201, { json: room });
  const recordPath = '/rooms/' + created.id;
  const updated = (await request('PATCH', recordPath, 200, { json: { capacity: 44 } })).body;
  const history = (await request('GET', recordPath + '/history', 200)).body;
  const readFromNewProcess = () => JSON.parse(execFileSync(process.execPath, ['-e',
    'const { rooms, readStore } = require("./data/store"); const { pool } = require("./config/database"); ' +
      'readStore(() => ({ records: rooms.list(), history: rooms.history() })).then(result => console.log(JSON.stringify(result))).finally(() => pool.end());'
  ], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }));
  const restarted = readFromNewProcess();
  assert.deepEqual(restarted.records.find(item => item.id === created.id), updated);
  assert.ok(restarted.history.some(event => event.archiveId === history[0].archiveId));
  t.mock.method(fileLogger, 'error', () => {});
  await pool.query("ALTER TABLE archive ADD CONSTRAINT test_archive_write CHECK (event->'after'->>'capacity' IS DISTINCT FROM '55') NOT VALID");
  try {
    await request('PATCH', recordPath, 500, { json: { capacity: 55 } });
  } finally {
    await pool.query('ALTER TABLE archive DROP CONSTRAINT test_archive_write');
  }
  assert.deepEqual((await request('GET', recordPath, 200)).body, updated);
  assert.deepEqual((await request('GET', recordPath + '/history', 200)).body, history);
  assert.deepEqual(readFromNewProcess().records.find(item => item.id === created.id), updated);
  await request('DELETE', recordPath, 204);
});

test('Блокировка PostgreSQL ограничивает время ожидания записи и оставляет чтение доступным', async t => {
  const snapshot = (await request('GET', '/rooms', 200)).body;
  t.mock.method(fileLogger, 'error', () => {});
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM booking_state WHERE id = 1 FOR UPDATE');
    const response = await request('POST', '/rooms', 503, { json: room });
    assert.equal(response.body.error.code, 'storage_busy');
    assert.deepEqual((await request('GET', '/rooms', 200)).body, snapshot);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  const { body: created } = await request('POST', '/rooms', 201, { json: room });
  await request('DELETE', '/rooms/' + created.id, 204);
});

test('Подстановка хэша другого аккаунта: вход отклонён с HTTP 401', async () => {
  const guest = { authenticated: false };
  const owner = { email: 'hash-owner@example.com', password: 'OwnerDemo123' };
  const other = { email: 'hash-other@example.com', password: 'OtherDemo456' };
  const { body: { user: ownerUser } } = await request('POST', '/auth/register', 201, { ...guest, json: owner });
  const { body: { user: otherUser } } = await request('POST', '/auth/register', 201, { ...guest, json: other });

  await request('POST', '/auth/login', 200, { ...guest, json: owner });
  await request('POST', '/auth/login', 200, { ...guest, json: other });
  console.log('До подстановки: оба тестовых аккаунта входят со своими паролями → 200.');

  const { rows: [original] } = await pool.query('SELECT credential_hash FROM accounts WHERE user_id = $1', [otherUser.id]);
  // Имитируем подстановку только в созданной тестом схеме PostgreSQL.
  await pool.query(
    'UPDATE accounts AS target SET credential_hash = source.credential_hash ' +
      'FROM accounts AS source WHERE target.user_id = $1 AND source.user_id = $2',
    [otherUser.id, ownerUser.id]
  );
  try {
    const response = await request('POST', '/auth/login', 401, {
      ...guest, json: { email: other.email, password: owner.password }
    });
    assert.equal(response.body.error.code, 'unauthorized');
    assert.equal(response.headers.get('set-cookie'), null);
    console.log('После подстановки: чужая почта + пароль владельца хэша → 401, сессия не создана.');
    await request('POST', '/auth/login', 200, { ...guest, json: owner });
  } finally {
    await pool.query('UPDATE accounts SET credential_hash = $1 WHERE user_id = $2', [original.credential_hash, otherUser.id]);
  }
  await request('POST', '/auth/login', 200, { ...guest, json: other });
  console.log('После восстановления исходного хэша: вход второго аккаунта → 200.');
});
