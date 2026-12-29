const { normalizeEmail } = require('../validation/apiResources');
const { registerAccount, findAccount, getRegisteredUser, readStore, writeStore } = require('./store');
const { credentialHash, matchesCredentials } = require('../utils/credentialHash');
const { ApiError, validationError } = require('../middlewares/apiErrors');

function checkedEmail(value) {
  const email = normalizeEmail(value);
  if (!email) throw validationError(['Укажите корректную электронную почту.']);
  return email;
}

function register(body) {
  const email = checkedEmail(body?.email);
  const password = body?.password;
  if (typeof password !== 'string' || password.length < 8 || password.length > 80 ||
      !/\p{L}/u.test(password) || !/\d/.test(password)) {
    throw validationError(['Пароль должен содержать от 8 до 80 символов, хотя бы одну букву и одну цифру.']);
  }
  const hash = credentialHash(email, password);
  return writeStore(() => registerAccount(email, hash));
}

function authenticate(body) {
  const email = checkedEmail(body?.email);
  const password = body?.password;
  if (typeof password !== 'string' || !password.length || password.length > 80) {
    throw validationError(['Введите пароль длиной до 80 символов.']);
  }
  return readStore(() => {
    const account = findAccount(email);
    if (!matchesCredentials(email, password, account?.credentialHash)) {
      throw new ApiError(401, 'unauthorized', 'Неверная почта или пароль.');
    }
    return getRegisteredUser(account.userId);
  });
}

module.exports = { register, authenticate };
