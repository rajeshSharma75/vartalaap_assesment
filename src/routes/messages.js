const express = require('express');
const { requireTenant } = require('../middleware/tenant');
const { createMessageSchema, messageId: messageIdSchema } = require('../validation/schemas');
const { errorBody, validationDetails } = require('../http/errors');
const { createMessage, findMessageForTenant, toMessage } = require('../repositories/messages');

const router = express.Router();

router.use(requireTenant);

router.post('/', (req, res) => {
  const parsed = createMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(errorBody('VALIDATION_ERROR', 'Invalid request payload', validationDetails(parsed)));
  }
  if (parsed.data.tenantId !== req.tenantId) {
    return res.status(403).json(errorBody('TENANT_MISMATCH', 'tenantId in the payload must match the x-tenant-id header'));
  }

  const message = createMessage(parsed.data);
  return res.status(201).json({ message: toMessage(message) });
});

router.get('/:messageId', (req, res) => {
  const parsed = messageIdSchema.safeParse(req.params.messageId);
  if (!parsed.success) {
    return res.status(400).json(errorBody('VALIDATION_ERROR', 'Invalid messageId', validationDetails(parsed)));
  }

  const message = findMessageForTenant(parsed.data, req.tenantId);
  if (!message) {
    return res.status(404).json(errorBody('MESSAGE_NOT_FOUND', 'Message not found'));
  }

  return res.json({ message: toMessage(message) });
});

module.exports = router;
