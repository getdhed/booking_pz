const fileLogger = require('../utils/fileLogger');

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function notFound() {
  return new ApiError(404, 'not_found', 'Ресурс не найден.');
}

function validationError(details) {
  return new ApiError(400, 'validation_error', 'Проверьте входные данные.', details);
}

function conflict(message) {
  return new ApiError(409, 'conflict', message);
}

function apiNotFound(req, res, next) {
  next(notFound());
}

function apiErrorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  let apiError = error;
  if (!(error instanceof ApiError)) {
    switch (error.status) {
      case 400:
        apiError = new ApiError(400, 'bad_request', 'Некорректный JSON или URL.');
        break;
      case 413:
        apiError = new ApiError(413, 'payload_too_large', 'Размер тела запроса превышает 16 КБ.');
        break;
      case 415:
        apiError = new ApiError(415, 'unsupported_media_type', 'Отправьте JSON в кодировке UTF-8.');
        break;
      default:
        fileLogger.error(error.stack || error.message);
        apiError = new ApiError(500, 'internal_error', 'Внутренняя ошибка сервера.');
    }
  }

  return res.status(apiError.status).json({
    error: {
      code: apiError.code,
      message: apiError.message,
      details: apiError.details
    }
  });
}

module.exports = { ApiError, notFound, validationError, conflict, apiNotFound, apiErrorHandler };
