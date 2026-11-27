const { getDb, transaction } = require('../db');
const { isTransitionAllowed } = require('../domain/status');
const { updateMessageStatus } = require('../repositories/messages');
const { toMessage } = require('../http/serializers');

function handleProviderEvent(event) {
  const db = getDb();

  return transaction(db, () => {
    const existing = db
      .prepare('SELECT message_id, outcome FROM webhook_events WHERE event_id = ?')
      .get(event.eventId);

    if (existing) {
      const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(existing.message_id);
      return {
        duplicate: true,
        applied: existing.outcome === 'APPLIED',
        outcome: existing.outcome,
        ignoredReason: 'DUPLICATE_EVENT',
        message: message ? toMessage(message) : null,
      };
    }

    const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(event.messageId);
    if (!message) {
      return { notFound: true };
    }

    const applied = isTransitionAllowed(message.status, event.status);

    // The event is persisted in the same transaction as its effect, so a
    // successful response always means the event is durable.
    db.prepare(`
      INSERT INTO webhook_events (event_id, message_id, status, occurred_at, received_at, outcome)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(event.eventId, event.messageId, event.status, event.occurredAt, new Date().toISOString(), applied ? 'APPLIED' : 'IGNORED');

    const updated = applied ? updateMessageStatus(event.messageId, event.status, event.occurredAt) : message;

    return {
      duplicate: false,
      applied,
      outcome: applied ? 'APPLIED' : 'IGNORED',
      ignoredReason: applied ? null : 'STATUS_NOT_ADVANCED',
      message: toMessage(updated),
    };
  });
}

function countEvents() {
  return getDb().prepare('SELECT COUNT(*) AS total FROM webhook_events').get().total;
}

module.exports = { handleProviderEvent, countEvents };
