(() => {
  const resources = {
    rooms: {
      create: {
        name: 'Переговорная «Дельта»', roomNumber: '410', location: 'Главный корпус',
        floor: 4, capacity: 16
      },
      patch: { capacity: 18 },
      label: room => room.roomNumber + ' · ' + room.name
    },
    users: {
      create: { name: 'Иван Петров', email: 'ivan@example.com' },
      patch: { name: 'Иван Иванов' },
      label: user => user.name + ' · ' + user.email
    },
    bookings: {
      create: {
        roomId: 1, userId: 1, startsAt: '2030-01-15T11:00:00Z', endsAt: '2030-01-15T12:00:00Z'
      },
      patch: { endsAt: '2030-01-15T12:30:00Z' },
      label: booking => 'Комната ' + booking.roomId + ' · ' +
        (booking.status === 'cancelled' ? 'Отменено' : 'Активно')
    }
  };

  const actions = {
    list: { method: 'GET', target: 'collection' },
    read: { method: 'GET', target: 'record', loadEditor: true },
    create: { method: 'POST', target: 'collection', hasBody: true, updateList: true, loadEditor: true },
    replace: { method: 'PUT', target: 'record', hasBody: true, updateList: true, loadEditor: true },
    edit: { method: 'PATCH', target: 'record', hasBody: true, updateList: true, loadEditor: true },
    delete: { method: 'DELETE', target: 'record', updateList: true },
    roomBookings: { method: 'GET', target: 'record', suffix: '/bookings' },
    cancel: { method: 'POST', target: 'record', suffix: '/cancel', updateList: true, loadEditor: true },
    head: { method: 'HEAD', target: 'either' },
    options: { method: 'OPTIONS', target: 'either' }
  };

  const controls = document.getElementById('api-controls');
  const records = document.getElementById('api-records');
  const recordId = document.getElementById('api-id');
  const anonymous = document.getElementById('api-anonymous');
  const accessNote = document.getElementById('api-access-note');
  const editor = document.getElementById('api-body');
  const requestPath = document.getElementById('api-request-path');
  const responseStatus = document.getElementById('api-status');
  const responseHeader = document.getElementById('api-response-header');
  const responseBody = document.getElementById('api-response-body');
  let resource = controls.dataset.resourceSelected;

  function writeExample(example) {
    editor.value = JSON.stringify(resources[resource][example], null, 2);
  }

  function selectRecord() {
    for (const button of records.querySelectorAll('[data-id]')) {
      button.setAttribute('aria-pressed', String(button.dataset.id === recordId.value.trim()));
    }
  }

  function showListMessage(message) {
    const item = document.createElement('li');
    item.className = 'api-muted';
    item.textContent = message;
    records.replaceChildren(item);
  }

  function renderRecords(items) {
    if (items.length === 0) {
      showListMessage('Записей пока нет.');
      return;
    }

    records.replaceChildren(...items.map(record => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.id = record.id;
      button.textContent = '#' + record.id + ' ' + resources[resource].label(record);
      item.append(button);
      return item;
    }));
    selectRecord();
  }

  function showResponse(status, kind, body = '', header = '') {
    responseStatus.textContent = status;
    responseStatus.dataset.kind = kind;
    responseBody.textContent = body;
    responseHeader.textContent = header;
    responseHeader.hidden = !header;
  }

  async function refreshList(path) {
    try {
      const response = await fetch(path, { cache: 'no-store' });
      if (response.ok) {
        renderRecords(await response.json());
        return;
      }
    } catch {
      // Не заменяем результат уже выполненной операции ошибкой списка.
    }
    showListMessage('Не удалось обновить список.');
  }

  async function send(actionName) {
    const action = actions[actionName];
    const { method } = action;
    const id = recordId.value.trim();
    const listPath = '/api/' + resource;
    const usesId = action.target === 'record' || (action.target === 'either' && id !== '');

    if (usesId && (!id || id === '.' || id === '..')) {
      requestPath.textContent = '';
      showResponse('Запрос не отправлен', 'notice', 'Укажите ID записи.');
      recordId.focus();
      return;
    }

    const path = usesId ? listPath + '/' + encodeURIComponent(id) + (action.suffix || '') : listPath;
    const headers = {};
    if (action.hasBody) headers['Content-Type'] = 'application/json';

    controls.disabled = true;
    requestPath.textContent = method + ' ' + path;
    showResponse('Отправка запроса…', 'notice');
    try {
      const response = await fetch(path, {
        method, headers, cache: 'no-store',
        credentials: anonymous.checked ? 'omit' : 'same-origin',
        body: action.hasBody ? editor.value : undefined
      });
      const text = await response.text();
      const json = text && response.headers.get('Content-Type')?.includes('application/json');
      const payload = json ? JSON.parse(text) : null;
      const formatted = json ? JSON.stringify(payload, null, 2) : text;
      const responseHeaders = ['Location', 'Allow', 'WWW-Authenticate']
        .filter(name => response.headers.has(name))
        .map(name => name + ': ' + response.headers.get(name));
      showResponse(
        'HTTP ' + response.status, response.ok ? 'success' : 'error',
        formatted || 'Тело ответа пустое.', responseHeaders.join('\n')
      );

      if (!response.ok) {
        if (actionName === 'list') showListMessage('Не удалось получить список.');
        return;
      }
      if (actionName === 'list') renderRecords(payload);
      if (action.loadEditor) {
        const { id: returnedId, ...body } = payload;
        recordId.value = returnedId;
        editor.value = JSON.stringify(body, null, 2);
        selectRecord();
      }
      if (action.updateList) await refreshList(listPath);
    } catch {
      showResponse('Ответ не получен', 'error', 'Проверьте, запущен ли сервер, и повторите запрос.');
      if (actionName === 'list') showListMessage('Не удалось получить список.');
    } finally {
      controls.disabled = false;
    }
  }

  const resourceButtons = controls.querySelectorAll('[data-resource]');
  const restrictedControls = controls.querySelectorAll('[data-write], [data-extra]');

  function updateAccess() {
    let writable = false;
    for (const button of resourceButtons) {
      const selected = button.dataset.resource === resource;
      button.setAttribute('aria-pressed', String(selected));
      if (selected) writable = button.dataset.writable === 'true';
    }

    for (const control of restrictedControls) {
      const otherResource = control.dataset.extra && control.dataset.extra !== resource;
      control.hidden = Boolean(otherResource) || ('write' in control.dataset && !writable);
    }

    if (writable) {
      accessNote.textContent = 'Доступны просмотр и изменение записей.';
    } else {
      accessNote.textContent = resource === 'users'
        ? 'Изменение пользователей доступно супер-администратору.'
        : 'Изменение записей доступно администратору и супер-администратору.';
    }
  }

  for (const button of resourceButtons) {
    button.addEventListener('click', () => {
      if (resource === button.dataset.resource) return;

      resource = button.dataset.resource;
      recordId.value = '';
      anonymous.checked = false;
      updateAccess();
      writeExample('create');
      showListMessage('Загрузка списка…');
      send('list');
    });
  }

  for (const button of controls.querySelectorAll('[data-example]')) {
    button.addEventListener('click', () => {
      writeExample(button.dataset.example);
      editor.focus();
    });
  }

  for (const button of controls.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => send(button.dataset.action));
  }

  recordId.addEventListener('input', selectRecord);
  recordId.addEventListener('keydown', event => {
    if (event.key === 'Enter') send('read');
  });
  records.addEventListener('click', event => {
    const button = event.target.closest('[data-id]');
    if (!button) return;
    recordId.value = button.dataset.id;
    selectRecord();
    send('read');
  });

  updateAccess();
  writeExample('create');
  send('list');
})();
