const validationSettings = require('../config/validationSettings');

function validateWebRoom(body) {
  const errors = [];
  const room = {};
  const settings = validationSettings.room;

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: ['Отправьте заполненную форму с данными комнаты.'] };
  }

  function text(field, label) {
    const rules = settings[field];
    const value = body[field];

    if (value === undefined || value === null) {
      if (rules.required) {
        errors.push(`${label}: поле обязательно для заполнения.`);
      } else {
        room[field] = '';
      }
      return;
    }

    if (typeof value !== 'string') {
      errors.push(`${label}: требуется текст.`);
      return;
    }

    // Браузер отправляет переносы textarea как CRLF; нормализуем их перед подсчётом длины.
    const trimmed = value.replace(/\r\n?/g, '\n').trim();

    if (rules.required && trimmed.length === 0) {
      errors.push(`${label}: поле обязательно для заполнения.`);
      return;
    }

    if (trimmed.length < rules.minLength || trimmed.length > rules.maxLength) {
      if (rules.minLength > 0) {
        errors.push(`${label}: допустимая длина от ${rules.minLength} до ${rules.maxLength} символов.`);
      } else {
        errors.push(`${label}: не более ${rules.maxLength} символов.`);
      }
      return;
    }

    room[field] = trimmed;
  }

  function integer(field, label) {
    const rules = settings[field];
    const value = body[field];
    const message = `${label}: требуется целое число от ${rules.min} до ${rules.max}.`;

    if ((value === undefined || value === null || value === '') && !rules.required) {
      room[field] = null;
      return;
    }

    const isDigitString = typeof value === 'string' && value.length > 0 &&
      !/[^0-9]/.test(value) && value.length <= String(rules.max).length;
    if (typeof value !== 'number' && !isDigitString) {
      errors.push(message);
      return;
    }

    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < rules.min || number > rules.max) {
      errors.push(message);
      return;
    }

    room[field] = number;
  }

  text('name', 'Название');
  text('roomNumber', 'Номер комнаты');
  text('location', 'Расположение');
  integer('floor', 'Этаж');
  integer('capacity', 'Вместимость');
  text('description', 'Описание');

  return { errors, room };
}

module.exports = validateWebRoom;
