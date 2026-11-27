try {
  process.loadEnvFile();
} catch {
  // .env is optional; environment variables and defaults still apply.
}

const config = require('./config');
const { initDb, closeDb, listMigrations } = require('./db');

initDb();
console.log(JSON.stringify({ database: config.databasePath, migrations: listMigrations() }, null, 2));
closeDb();
