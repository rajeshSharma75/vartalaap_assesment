try {
  process.loadEnvFile();
} catch {
  // .env is optional; environment variables and defaults still apply.
}

const config = require('./config');
const { initDb, closeDb } = require('./db');
const { createApp } = require('./app');
const logger = require('./logger');

initDb();
const app = createApp();
const server = app.listen(config.port, () => {
  logger.info('server_started', { port: config.port, env: config.env, databasePath: config.databasePath });
});

server.on('error', (error) => {
  logger.error('server_error', { message: error.message });
  process.exit(1);
});

function shutdown(signal) {
  logger.info('server_stopping', { signal });
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = server;
