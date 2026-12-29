require('dotenv').config({ quiet: true });

const { Client, Pool } = require('pg');

const database = process.env.DB_NAME || 'booking_pz3';
const schema = process.env.BOOKING_DB_SCHEMA || 'public';
const connection = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  connectionTimeoutMillis: 5000
};

function quoteIdentifier(identifier) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(identifier)) {
    throw new Error('Имя базы или схемы должно содержать строчные латинские буквы, цифры и подчёркивания.');
  }
  return '"' + identifier + '"';
}

quoteIdentifier(database);
quoteIdentifier(schema);

const pool = new Pool({ ...connection, database, options: '-c search_path=' + schema });

async function createDatabase() {
  const client = new Client({ ...connection, database: 'postgres' });
  await client.connect();
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!existing.rowCount) {
      try {
        await client.query('CREATE DATABASE ' + quoteIdentifier(database));
      } catch (error) {
        if (error.code !== '42P04') throw error;
      }
    }
  } finally {
    await client.end();
  }
}

module.exports = { pool, schema, database, quoteIdentifier, createDatabase };
