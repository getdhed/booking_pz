const { validationError } = require('../middlewares/apiErrors');

const listFields = {
  rooms: {
    sort: ['id', 'name', 'roomNumber', 'location', 'floor', 'capacity', 'revision'],
    search: ['name', 'roomNumber', 'location', 'description'],
    filters: { location: 'text', roomNumber: 'text', floor: 'integer', minCapacity: 'minimum' }
  },
  users: {
    sort: ['id', 'name', 'email', 'revision'],
    search: ['name', 'email'],
    filters: { email: 'text' }
  },
  bookings: {
    sort: ['id', 'roomId', 'userId', 'startsAt', 'endsAt', 'status', 'revision'],
    search: ['startsAt', 'endsAt', 'status'],
    filters: { roomId: 'integer', userId: 'integer', status: 'status' }
  }
};

function positiveNumber(value, field, maximum = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) ||
      !Number.isSafeInteger(Number(value)) || Number(value) > maximum) {
    throw validationError([field + ': требуется целое число от 1 до ' + maximum + '.']);
  }
  return Number(value);
}

function queryList(records, resource, query) {
  const { sort: sortFields, search, filters } = listFields[resource];
  const allowed = ['page', 'limit', 'sort', 'order', 'q', ...Object.keys(filters)];
  for (const [field, value] of Object.entries(query)) {
    if (!allowed.includes(field) || typeof value !== 'string' || !value.trim() || value.length > 200) {
      throw validationError(['Некорректный параметр запроса: ' + field + '.']);
    }
  }
  const sort = query.sort ?? 'id';
  const order = query.order ?? 'asc';
  if (!sortFields.includes(sort)) throw validationError(['sort: ' + sortFields.join(', ') + '.']);
  if (!['asc', 'desc'].includes(order)) throw validationError(['order: asc или desc.']);
  const page = positiveNumber(query.page ?? '1', 'page', 10000);
  const limit = positiveNumber(query.limit ?? '10', 'limit', 50);

  let items = records;
  for (const [field, type] of Object.entries(filters)) {
    if (query[field] === undefined) continue;
    const value = query[field];
    if (type === 'text') {
      items = items.filter(item => item[field].toLowerCase() === value.trim().toLowerCase());
    } else if (type === 'status') {
      if (!['active', 'cancelled'].includes(value)) throw validationError(['status: active или cancelled.']);
      items = items.filter(item => item.status === value);
    } else {
      const number = positiveNumber(value, field);
      items = items.filter(item => type === 'minimum' ? item.capacity >= number : item[field] === number);
    }
  }
  if (query.q) {
    const needle = query.q.trim().toLowerCase();
    items = items.filter(item => search.some(field => String(item[field]).toLowerCase().includes(needle)));
  }
  const direction = order === 'desc' ? -1 : 1;
  const sorted = [...items].sort((a, b) => {
    const left = a[sort];
    const right = b[sort];
    const comparison = typeof left === 'string' ? left.localeCompare(right, 'ru') : left - right;
    return comparison * direction || a.id - b.id;
  });
  const offset = (page - 1) * limit;
  return { data: sorted.slice(offset, offset + limit), meta: { page, limit, total: sorted.length } };
}

module.exports = { queryList, listFields };
