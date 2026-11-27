const express = require('express');
const { requireTenant } = require('../middleware/tenant');
const { conversationId: conversationIdSchema, paginationSchema } = require('../validation/schemas');
const { errorBody, validationDetails } = require('../http/errors');
const { listConversationMessages, toMessage } = require('../repositories/messages');

const router = express.Router();

router.use(requireTenant);

function encodeCursor(seq) {
  return Buffer.from(String(seq)).toString('base64url');
}

function decodeCursor(cursor) {
  const raw = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const seq = Number(raw);
  return Number.isSafeInteger(seq) ? seq : null;
}

router.get('/:conversationId/messages', (req, res) => {
  const params = conversationIdSchema.safeParse(req.params.conversationId);
  if (!params.success) {
    return res.status(400).json(errorBody('VALIDATION_ERROR', 'Invalid conversationId', validationDetails(params)));
  }

  const query = paginationSchema.safeParse(req.query);
  if (!query.success) {
    return res.status(400).json(errorBody('VALIDATION_ERROR', 'Invalid pagination parameters', validationDetails(query)));
  }

  let afterSeq = 0;
  if (query.data.cursor) {
    afterSeq = decodeCursor(query.data.cursor);
    if (afterSeq === null) {
      return res.status(400).json(errorBody('INVALID_CURSOR', 'cursor is not valid for this endpoint'));
    }
  }

  const rows = listConversationMessages({
    tenantId: req.tenantId,
    conversationId: params.data,
    limit: query.data.limit,
    afterSeq,
  });

  const hasMore = rows.length > query.data.limit;
  const items = hasMore ? rows.slice(0, query.data.limit) : rows;

  return res.json({
    items: items.map(toMessage),
    nextCursor: hasMore ? encodeCursor(items[items.length - 1].seq) : null,
  });
});

module.exports = router;
