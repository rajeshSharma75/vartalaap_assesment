const crypto = require('node:crypto');
const logger = require('../logger');

function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  const requestId = req.get('x-request-id') || crypto.randomUUID();
  res.set('x-request-id', requestId);

  if (process.env.NODE_ENV === 'test') {
    return next();
  }

  res.on('finish', () => {
    logger.info('request', {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
    });
  });

  next();
}

module.exports = { requestLogger };
