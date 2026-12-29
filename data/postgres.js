const { pool, schema, quoteIdentifier } = require('../config/database');

const resources = ['rooms', 'users', 'bookings'];

async function loadState(client, write) {
  const metadata = await client.query('SELECT next_ids FROM booking_state WHERE id = 1' + (write ? ' FOR UPDATE' : ''));
  if (!metadata.rowCount) throw new Error('Хранилище PostgreSQL не инициализировано.');

  const state = { nextIds: metadata.rows[0].next_ids };
  for (const resource of resources) {
    const { rows } = await client.query('SELECT record FROM ' + resource + ' ORDER BY id');
    state[resource] = rows.map(row => row.record);
  }
  const { rows: accounts } = await client.query(
    'SELECT user_id AS "userId", email, credential_hash AS "credentialHash" FROM accounts ORDER BY user_id'
  );
  state.accounts = accounts.map(account => ({ ...account, userId: Number(account.userId) }));
  const { rows: events } = await client.query('SELECT event FROM archive ORDER BY sequence');
  state.archive = events.map(row => row.event);
  return state;
}

async function saveState(client, previous, next) {
  const currentAccountIds = new Set(next.accounts.map(account => account.userId));
  const removedAccounts = previous.accounts.filter(account => !currentAccountIds.has(account.userId));
  if (removedAccounts.length) {
    await client.query('DELETE FROM accounts WHERE user_id = ANY($1::bigint[])', [removedAccounts.map(account => account.userId)]);
  }

  for (const resource of resources) {
    if (previous[resource] === next[resource]) continue;
    const previousById = new Map(previous[resource].map(record => [record.id, record]));
    const nextIds = new Set(next[resource].map(record => record.id));
    const removed = previous[resource].filter(record => !nextIds.has(record.id)).map(record => record.id);
    if (removed.length) {
      await client.query('DELETE FROM ' + resource + ' WHERE id = ANY($1::bigint[])', [removed]);
    }
    const changed = next[resource].filter(record => previousById.get(record.id) !== record);
    if (changed.length) {
      await client.query(
        'INSERT INTO ' + resource + ' (id, record) ' +
        "SELECT (record->>'id')::bigint, record FROM jsonb_array_elements($1::jsonb) AS items(record) " +
        'ON CONFLICT (id) DO UPDATE SET record = EXCLUDED.record',
        [JSON.stringify(changed)]
      );
    }
  }

  const previousAccountIds = new Set(previous.accounts.map(account => account.userId));
  for (const account of next.accounts) {
    if (!previousAccountIds.has(account.userId)) {
      await client.query('INSERT INTO accounts (user_id, email, credential_hash) VALUES ($1, $2, $3)',
        [account.userId, account.email, account.credentialHash]);
    }
  }
  const newEvents = next.archive.slice(previous.archive.length);
  if (newEvents.length) {
    await client.query(
      'INSERT INTO archive (sequence, event) SELECT $1::bigint + position, event ' +
      'FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS items(event, position)',
      [previous.archive.length, JSON.stringify(newEvents)]
    );
  }
  if (previous.nextIds !== next.nextIds) {
    await client.query('UPDATE booking_state SET next_ids = $1 WHERE id = 1', [next.nextIds]);
  }
}

async function initialize(initialState) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['booking-pz3-schema:' + schema]);
    await client.query('CREATE SCHEMA IF NOT EXISTS ' + quoteIdentifier(schema));
    await client.query(`
      CREATE TABLE IF NOT EXISTS booking_state (
        id smallint PRIMARY KEY CHECK (id = 1),
        next_ids jsonb NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rooms (id bigint PRIMARY KEY, record jsonb NOT NULL);
      CREATE TABLE IF NOT EXISTS users (id bigint PRIMARY KEY, record jsonb NOT NULL);
      CREATE TABLE IF NOT EXISTS bookings (id bigint PRIMARY KEY, record jsonb NOT NULL);
      CREATE TABLE IF NOT EXISTS accounts (
        user_id bigint PRIMARY KEY REFERENCES users (id),
        email text UNIQUE NOT NULL,
        credential_hash text NOT NULL CHECK (credential_hash ~ '^scrypt[$][a-f0-9]{32}[$][a-f0-9]{64}$')
      );
      CREATE TABLE IF NOT EXISTS archive (sequence bigint PRIMARY KEY, event jsonb NOT NULL);
    `);
    const metadata = await client.query('SELECT 1 FROM booking_state WHERE id = 1');
    if (!metadata.rowCount) {
      const state = initialState();
      await client.query('INSERT INTO booking_state (id, next_ids) VALUES (1, $1)', [state.nextIds]);
      await saveState(client, { rooms: [], users: [], bookings: [], accounts: [], archive: [], nextIds: state.nextIds }, state);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { initialize, loadState, saveState };
