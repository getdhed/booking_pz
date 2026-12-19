const roomRules = require('../config/validationSettings').room;
const { listFields } = require('../validation/listQuery');

const integer = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const revision = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const string = { type: 'string' };
const dateTime = { type: 'string', format: 'date-time', example: '2035-06-15T10:00:00Z' };
const roomProperties = Object.fromEntries(Object.entries(roomRules).map(([field, rules]) => [
  field, 'min' in rules
    ? { type: 'integer', minimum: rules.min, maximum: rules.max }
    : { type: 'string', minLength: rules.minLength, maxLength: rules.maxLength }
]));
const resources = {
  rooms: {
    name: 'Комнаты', model: 'Room', properties: roomProperties,
    required: Object.keys(roomRules).filter(field => roomRules[field].required),
    example: { name: 'Переговорная «Дельта»', roomNumber: '410', location: 'Главный корпус', floor: 4, capacity: 16, description: '' },
    patch: { capacity: 18 }
  },
  users: {
    name: 'Пользователи', model: 'User', required: ['name', 'email'],
    properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, email: { type: 'string', format: 'email', maxLength: 254 } },
    example: { name: 'Иван Петров', email: 'ivan@example.com' },
    patch: { name: 'Иван Иванов' }
  },
  bookings: {
    name: 'Бронирования', model: 'Booking', required: ['roomId', 'userId', 'startsAt', 'endsAt'],
    properties: { roomId: integer, userId: integer, startsAt: dateTime, endsAt: dateTime,
      status: { type: 'string', enum: ['active', 'cancelled'], default: 'active' } },
    example: { roomId: 1, userId: 1, startsAt: '2035-06-15T10:00:00Z', endsAt: '2035-06-15T11:00:00Z', status: 'active' },
    patch: { status: 'cancelled' }
  }
};

const schemas = {
  Error: {
    type: 'object', required: ['error'],
    properties: { error: { type: 'object', required: ['code', 'message'],
      properties: { code: string, message: string, details: { description: 'Ошибки полей либо сведения о конфликте версии.' } } } }
  },
  ArchiveEvent: {
    type: 'object', required: ['archiveId', 'resource', 'recordId', 'operation', 'actor', 'timestamp'],
    properties: {
      archiveId: { type: 'string', format: 'uuid' }, resource: { type: 'string', enum: Object.keys(resources) },
      recordId: integer, operation: { type: 'string', enum: ['update', 'delete', 'cancel', 'conflict'] },
      actor: { type: 'string', enum: ['admin', 'superadmin'] }, timestamp: dateTime,
      before: { type: 'object', nullable: true }, after: { type: 'object', nullable: true },
      base: { type: 'object', nullable: true }, current: { type: 'object', nullable: true },
      attempted: { type: 'object', nullable: true }, attemptedOperation: string, expectedRevision: revision
    }
  }
};

const errorDescriptions = {
  400: 'Некорректные данные, параметры или номер версии.', 401: 'Требуется авторизация.',
  403: 'Недостаточно прав.', 404: 'Ресурс не найден.', 409: 'Дубликат, зависимая запись, занятый интервал или конфликт версий.',
  413: 'Превышен размер тела.', 415: 'Неподдерживаемый Content-Type.', 429: 'Слишком много запросов.',
  500: 'Ошибка сервера.', 503: 'Файл хранилища заблокирован другим процессом.'
};

const ref = name => ({ $ref: '#/components/schemas/' + name });
const arrayOf = schema => ({ type: 'array', items: schema });
const response = (description, schema, example) => ({
  description, ...(schema && { content: { 'application/json': { schema, ...(example && { example }) } } })
});
const errors = (...codes) => {
  const possibleCodes = codes.includes(429) ? [...codes, 503] : codes;
  return Object.fromEntries(possibleCodes.map(code => [code, response(errorDescriptions[code], ref('Error'))]));
};
const body = (schema, example) => ({
  required: true, content: { 'application/json': { schema, example } }
});
const idParameter = { name: 'id', in: 'path', required: true, schema: integer };
const revisionParameter = { name: 'revision', in: 'query', required: true, schema: revision, description: 'Версия, полученная при чтении записи.' };
const security = [{ bearerAuth: [] }, { sessionCookie: [] }];
const paths = {};

function listParameters(resource) {
  const { sort, filters } = listFields[resource];
  return [
    { name: 'page', schema: { type: 'integer', minimum: 1, maximum: 10000, default: 1 } },
    { name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
    { name: 'sort', schema: { type: 'string', enum: sort, default: 'id' } },
    { name: 'order', schema: { type: 'string', enum: ['asc', 'desc'], default: 'asc' } },
    { name: 'q', schema: { type: 'string', maxLength: 200 } },
    ...Object.entries(filters).map(([name, type]) => ({
      name, schema: type === 'status' ? resources.bookings.properties.status : type === 'text' ? string : integer
    }))
  ].map(parameter => ({ ...parameter, in: 'query', required: false }));
}

for (const [resource, { name, model, properties, required, example, patch }] of Object.entries(resources)) {
  const tag = [name];
  const permission = resource === 'users' ? 'Требуется супер-администратор.' : 'Требуется администратор или супер-администратор.';
  schemas[model] = {
    type: 'object', required: ['id', 'revision', ...Object.keys(properties)],
    properties: { id: integer, revision, ...properties }
  };
  schemas[model + 'Create'] = { type: 'object', additionalProperties: false, required, properties };
  schemas[model + 'Replace'] = {
    type: 'object', additionalProperties: false, required: [...required, 'revision'], properties: { ...properties, revision }
  };
  schemas[model + 'Patch'] = {
    type: 'object', additionalProperties: false, minProperties: 2, required: ['revision'], properties: { ...properties, revision }
  };
  const modelSchema = ref(model);
  const sample = { id: 4, ...example, revision: 0 };
  const base = '/' + resource;
  const historyResponse = { 200: response('Архив событий, начиная с последнего.', arrayOf(ref('ArchiveEvent'))), ...errors(400, 401, 403, 404, 500) };
  paths[base] = {
    get: {
      tags: tag, summary: 'Список', description: 'Без параметров — весь массив. С параметрами — страница с meta.',
      parameters: listParameters(resource), responses: {
        200: response('Список записей', { oneOf: [arrayOf(modelSchema), {
          type: 'object', required: ['data', 'meta'], properties: {
            data: arrayOf(modelSchema), meta: { type: 'object', properties: { page: integer, limit: integer, total: { type: 'integer', minimum: 0 } } }
          }
        }] }), ...errors(400, 500)
      }
    },
    post: {
      tags: tag, summary: 'Создать', description: permission, security, requestBody: body(ref(model + 'Create'), example),
      responses: { 201: { ...response('Создано', modelSchema, sample), headers: { Location: { schema: string } } },
        ...errors(400, 401, 403, 409, 413, 415, 429, 500) }
    }
  };
  paths[base + '/{id}'] = {
    parameters: [idParameter],
    get: { tags: tag, summary: 'Получить запись', responses: { 200: response('Запись', modelSchema, sample), ...errors(400, 404, 500) } },
    put: { tags: tag, summary: 'Полностью заменить', description: permission, security,
      requestBody: body(ref(model + 'Replace'), { ...example, revision: 0 }),
      responses: { 200: response('Обновлено', modelSchema, { ...sample, revision: 1 }), ...errors(400, 401, 403, 404, 409, 413, 415, 429, 500) } },
    patch: { tags: tag, summary: 'Частично изменить', description: permission, security,
      requestBody: body(ref(model + 'Patch'), { ...patch, revision: 0 }),
      responses: { 200: response('Обновлено', modelSchema, { ...sample, ...patch, revision: 1 }), ...errors(400, 401, 403, 404, 409, 413, 415, 429, 500) } },
    delete: { tags: tag, summary: 'Удалить с сохранением в архиве', description: permission, security, parameters: [revisionParameter],
      responses: { 204: response('Удалено'), ...errors(400, 401, 403, 404, 409, 429, 500) } }
  };
  paths[base + '/history'] = { get: { tags: tag, summary: 'Архив ресурса', description: permission, security, responses: historyResponse } };
  paths[base + '/{id}/history'] = { get: { tags: tag, summary: 'Архив записи, включая удалённые', description: permission, security, parameters: [idParameter], responses: historyResponse } };
}

paths['/rooms/{id}/bookings'] = {
  get: { tags: ['Комнаты'], summary: 'Бронирования комнаты', parameters: [idParameter],
    responses: { 200: response('Список', arrayOf(ref('Booking'))), ...errors(400, 404, 500) } }
};
paths['/users/{id}/bookings'] = {
  get: { tags: ['Пользователи'], summary: 'Бронирования пользователя', parameters: [idParameter],
    responses: { 200: response('Список', arrayOf(ref('Booking'))), ...errors(400, 404, 500) } }
};
paths['/bookings/{id}/cancel'] = {
  post: { tags: ['Бронирования'], summary: 'Отменить бронирование', security, parameters: [idParameter, revisionParameter],
    responses: { 200: response('Отменено', ref('Booking')), ...errors(400, 401, 403, 404, 409, 429, 500) } }
};

const sessionRoles = { type: 'string', enum: ['user', 'admin', 'superadmin'] };
const adminRoles = { type: 'string', enum: ['admin', 'superadmin'] };
const sessionUser = {
  type: 'object', nullable: true, required: ['role', 'name'],
  properties: { role: sessionRoles, name: string, id: integer, email: { type: 'string', format: 'email' } }
};
const loginOption = {
  type: 'object', required: ['role', 'name', 'requiresToken'],
  properties: { role: adminRoles, name: string, requiresToken: { type: 'boolean' } }
};
paths['/session'] = {
  get: {
    tags: ['Сессия'], summary: 'Проверить текущую сессию',
    responses: { 200: response('Состояние входа и доступные роли', {
      type: 'object', required: ['user', 'loginOptions'],
      properties: { user: sessionUser, loginOptions: arrayOf(loginOption) }
    }) }
  },
  post: {
    tags: ['Сессия'], summary: 'Войти как администратор в учебном режиме',
    requestBody: body({
      type: 'object', required: ['role'], properties: { role: adminRoles, token: string }
    }, { role: 'admin' }),
    responses: { 200: response('Сессия открыта', {
      type: 'object', required: ['user'], properties: { user: sessionUser }
    }), ...errors(400, 401, 403, 413, 415, 429, 500) }
  },
  delete: {
    tags: ['Сессия'], summary: 'Выйти из системы',
    responses: { 204: response('Сессия закрыта'), ...errors(403, 429, 500) }
  }
};
const credentialsSchema = {
  type: 'object', required: ['email', 'password'],
  properties: {
    email: { type: 'string', format: 'email', maxLength: 254 },
    password: { type: 'string', format: 'password', minLength: 1, maxLength: 80 }
  }
};
const accountResponse = {
  type: 'object', required: ['user'], properties: { user: sessionUser }
};
paths['/auth/register'] = {
  post: {
    tags: ['Сессия'], summary: 'Зарегистрировать пользователя',
    requestBody: body({
      ...credentialsSchema,
      properties: { ...credentialsSchema.properties, password: {
        ...credentialsSchema.properties.password, minLength: 8,
        description: 'Хотя бы одна буква и одна цифра.'
      } }
    }, { email: 'new@example.com', password: 'Example123' }),
    responses: { 201: response('Учётная запись создана', accountResponse), ...errors(400, 403, 409, 413, 415, 429, 500) }
  }
};
paths['/auth/login'] = {
  post: {
    tags: ['Сессия'], summary: 'Войти по почте и паролю',
    requestBody: body(credentialsSchema, { email: 'new@example.com', password: 'Example123' }),
    responses: { 200: response('Сессия открыта', accountResponse), ...errors(400, 401, 403, 413, 415, 429, 500) }
  }
};
paths['/validation'] = {
  get: {
    tags: ['Сессия'], summary: 'Получить правила валидации комнаты',
    responses: { 200: response('Границы и обязательность полей', { type: 'object' }) }
  }
};

module.exports = {
  openapi: '3.0.3',
  info: { title: 'REST API бронирования переговорных комнат', version: '3.0.0',
    description: 'ПЗ №3. CRUD трёх ресурсов, сессия React-клиента, оптимистическая блокировка по revision и история операций.' },
  servers: [{ url: '/api' }],
  tags: [...Object.values(resources).map(resource => ({ name: resource.name })), { name: 'Сессия' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer' },
      sessionCookie: { type: 'apiKey', in: 'cookie', name: 'pz23_session' }
    },
    schemas
  },
  paths
};
