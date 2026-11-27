const express = require('express');
const { getDb } = require('../db');

const router = express.Router();

router.get('/health', (req, res) => {
  let database = 'ok';
  try {
    getDb().prepare('SELECT 1 AS ok').get();
  } catch {
    database = 'unavailable';
  }

  const healthy = database === 'ok';
  return res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    checks: { database },
  });
});

module.exports = router;
