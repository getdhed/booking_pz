const express = require('express');
const path = require('node:path');
const swaggerUi = require('swagger-ui-express');
const { initializeStore, readStore } = require('./data/store');
const openapi = require('./docs/openapi');

const logger = require('./middlewares/logger');
const apiRoutes = require('./routes/apiRoutes');
const { apiNotFound, apiErrorHandler } = require('./middlewares/apiErrors');
const createWebRoutes = require('./routes/webRoutes');
const notFound = require('./middlewares/notFound');
const webErrorHandler = require('./middlewares/webErrorHandler');
const fileLogger = require('./utils/fileLogger');
const { validateStoredResources } = require('./validation/apiResources');

const app = express();
const port = Number(process.env.PORT || 3002);

app.disable('x-powered-by');
app.locals.currentUser = null;
app.locals.canManageRooms = false;
app.locals.canManageUsers = false;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(logger);
app.use('/public', express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapi));
app.use('/api', apiRoutes, apiNotFound, apiErrorHandler);
app.use(createWebRoutes());
app.use(notFound);
app.use(webErrorHandler);

async function prepareDatabase(options) {
  await initializeStore(validateStoredResources, options);
  await readStore(validateStoredResources);
}

async function start() {
  await prepareDatabase();
  const server = app.listen(port, '127.0.0.1', () => {
    fileLogger.log('Сервер ПЗ №3 запущен на http://127.0.0.1:' + server.address().port);
  });
  server.on('error', error => {
    fileLogger.error('Не удалось запустить сервер:', error.message);
    process.exit(1);
  });
}

if (require.main === module) {
  start().catch(error => {
    fileLogger.error('Не удалось подготовить PostgreSQL:', error.message);
    process.exit(1);
  });
}

module.exports = app;
module.exports.prepareDatabase = prepareDatabase;
