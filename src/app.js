const express = require('express');
const { requestLogger } = require('./middleware/requestLogger');
const { errorBody } = require('./http/errors');
const logger = require('./logger');
const healthRouter = require('./routes/health');
const messagesRouter = require('./routes/messages');
const conversationsRouter = require('./routes/conversations');
const webhooksRouter = require('./routes/webhooks');

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(requestLogger);

  app.use(healthRouter);
  app.use('/api/v1/messages', messagesRouter);
  app.use('/api/v1/conversations', conversationsRouter);
  app.use('/api/v1/webhooks', webhooksRouter);

  app.use((req, res) => res.status(404).json(errorBody('NOT_FOUND', 'Route not found')));

  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json(errorBody('INVALID_JSON', 'Request body is not valid JSON'));
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json(errorBody('PAYLOAD_TOO_LARGE', 'Request body is too large'));
    }
    logger.error('unhandled_error', { message: error.message, stack: error.stack });
    return res.status(500).json(errorBody('INTERNAL_ERROR', 'Unexpected server error'));
  });

  return app;
}

module.exports = { createApp };
