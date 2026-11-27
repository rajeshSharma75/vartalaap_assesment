const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

let db = null;

function getDb() {
  if (!db) {
    throw new Error('Database has not been initialised');
  }
  return db;
}

function transaction(database, fn) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function migrate(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const applied = new Set(database.prepare('SELECT name FROM schema_migrations').all().map((row) => row.name));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    transaction(database, () => {
      database.exec(sql);
      database.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(file, new Date().toISOString());
    });
  }
}

function initDb(options = {}) {
  if (db) {
    return db;
  }
  const databasePath = options.databasePath || config.databasePath;
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }
  db = new DatabaseSync(databasePath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  return db;
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

function listMigrations() {
  return getDb()
    .prepare('SELECT name, applied_at AS appliedAt FROM schema_migrations ORDER BY name')
    .all();
}

module.exports = { getDb, initDb, migrate, closeDb, transaction, listMigrations };
