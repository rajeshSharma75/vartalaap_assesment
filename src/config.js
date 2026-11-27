const path = require('node:path');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  env: process.env.NODE_ENV || 'development',
  databasePath: process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'app.db'),
  maxTextLength: Number(process.env.MAX_MESSAGE_TEXT_LENGTH) || 4096,
  defaultPageLimit: 20,
  maxPageLimit: Number(process.env.MAX_PAGE_LIMIT) || 100,
};
