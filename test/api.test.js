const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, mock, test } = require('node:test');
const app = require('../server');
const { rooms } = require('../data/store');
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
});

async function request(method, path, expected, options = {}) {
  const { json, raw, authenticated = true, credential = path.startsWith('/users') ? superToken : token } = options;
  const headers = {};
  if (authenticated) headers.Authorization = 'Bearer ' + credential;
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
    body: new URLSearchParams(credential ? { token: credential } : {}),
    redirect: 'manual'
  });
  assert.equal(response.status, 303);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /^pz22_session=/);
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
  const userCookie = await login('user');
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
    assert.deepEqual(patched, { ...created, ...changes });
    assert.deepEqual((await request('PUT', path, 200, { json: initial })).body, created);
    assert.equal((await request('DELETE', path, 204)).body, '');

    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
      const options = ['PUT', 'PATCH'].includes(method) ? { json: initial } : {};
      const { body } = await request(method, path, 404, options);
      assert.equal(body.error.code, 'not_found');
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
  await request('POST', path + '/cancel', 404);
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
