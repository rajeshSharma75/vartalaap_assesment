const express = require('express');
const { webhookEventSchema } = require('../validation/schemas');
const { errorBody, validationDetails } = require('../http/errors');
const { handleProviderEvent } = require('../services/webhook');

const router = express.Router();

router.post('/provider', (req, res) => {
  const parsed = webhookEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(errorBody('VALIDATION_ERROR', 'Invalid webhook payload', validationDetails(parsed)));
  }

  const result = handleProviderEvent(parsed.data);
  if (result.notFound) {
    return res.status(404).json(errorBody('MESSAGE_NOT_FOUND', `No message exists for messageId ${parsed.data.messageId}`));
  }

  return res.json({
    eventId: parsed.data.eventId,
    messageId: parsed.data.messageId,
    duplicate: result.duplicate,
    applied: result.applied,
    outcome: result.outcome,
    ignoredReason: result.ignoredReason,
    message: result.message,
  });
});

module.exports = router;
