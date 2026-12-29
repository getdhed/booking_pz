const { createDatabase, database } = require('../config/database');

createDatabase().then(() => {
  console.log('База PostgreSQL готова: ' + database);
}).catch(error => {
  console.error('Не удалось создать базу PostgreSQL:', error.message);
  process.exitCode = 1;
});
