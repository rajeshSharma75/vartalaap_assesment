const crypto = require('node:crypto');
const { getDb } = require('../db');
const { toMessage } = require('../http/serializers');
const { STATUS_TIMESTAMP_COLUMN } = require('../domain/status');

function createMessage({ tenantId, conversationId, to, text, status = 'QUEUED' }) {
  const now = new Date().toISOString();
  const id = `msg_${crypto.randomUUID()}`;
  getDb()
    .prepare(`
      INSERT INTO messages (id, tenant_id, conversation_id, recipient, text, status, created_at, updated_at, status_updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(id, tenantId, conversationId, to, text, status, now, now, now);
  return findMessageById(id);
}

function findMessageById(id) {
  return getDb().prepare('SELECT * FROM messages WHERE id = ?').get(id);
}

function findMessageForTenant(id, tenantId) {
  return getDb().prepare('SELECT * FROM messages WHERE id = ? AND tenant_id = ?').get(id, tenantId);
}

function listConversationMessages({ tenantId, conversationId, limit, afterSeq = 0 }) {
  const rows = getDb()
    .prepare(`
      SELECT * FROM messages
      WHERE tenant_id = ? AND conversation_id = ? AND seq > ?
      ORDER BY seq ASC
      LIMIT ?
    `)
    .all(tenantId, conversationId, afterSeq, limit + 1);
  return rows;
}

function updateMessageStatus(id, status, occurredAt) {
  const column = STATUS_TIMESTAMP_COLUMN[status];
  const now = new Date().toISOString();
  getDb()
    .prepare(`
      UPDATE messages
      SET status = ?, updated_at = ?, status_updated_at = ?, ${column} = ?
      WHERE id = ?
    `)
    .run(status, now, occurredAt, occurredAt, id);
  return findMessageById(id);
}

function countMessages(tenantId) {
  return getDb().prepare('SELECT COUNT(*) AS total FROM messages WHERE tenant_id = ?').get(tenantId).total;
}

module.exports = {
  createMessage,
  findMessageById,
  findMessageForTenant,
  listConversationMessages,
  updateMessageStatus,
  countMessages,
  toMessage,
};
