const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'messaging-api-'));
process.env.DATABASE_PATH = path.join(tempDir, 'test.db');
process.env.NODE_ENV = 'test';

const { initDb, closeDb, getDb } = require('../src/db');
const { createApp } = require('../src/app');

initDb();
const app = createApp();

after(() => {
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function createMessage(overrides = {}, tenantHeader = 'tenant-a') {
  const payload = {
    tenantId: 'tenant-a',
    conversationId: 'conv-100',
    to: '+919876543210',
    text: 'Your order has shipped',
    ...overrides,
  };
  return request(app)
    .post('/api/v1/messages')
    .set('x-tenant-id', tenantHeader)
    .send(payload);
}

function sendWebhook(event) {
  return request(app).post('/api/v1/webhooks/provider').send(event);
}

function eventCount() {
  return getDb().prepare('SELECT COUNT(*) AS total FROM webhook_events').get().total;
}

test('POST /api/v1/messages creates a QUEUED message', async () => {
  const response = await createMessage();

  assert.equal(response.status, 201);
  assert.match(response.body.message.id, /^msg_/);
  assert.equal(response.body.message.tenantId, 'tenant-a');
  assert.equal(response.body.message.conversationId, 'conv-100');
  assert.equal(response.body.message.to, '+919876543210');
  assert.equal(response.body.message.text, 'Your order has shipped');
  assert.equal(response.body.message.status, 'QUEUED');
  assert.ok(response.body.message.createdAt);
  assert.equal(response.body.message.createdAt, response.body.message.statusUpdatedAt);
  assert.ok(response.headers['x-request-id']);
});

test('invalid payloads return 400 with field details', async () => {
  const missing = await request(app)
    .post('/api/v1/messages')
    .set('x-tenant-id', 'tenant-a')
    .send({ conversationId: 'conv-100' });

  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.code, 'VALIDATION_ERROR');
  assert.ok(missing.body.error.details.some((detail) => detail.field === 'text'));
  assert.ok(missing.body.error.details.some((detail) => detail.field === 'to'));

  const tooLong = await createMessage({ text: 'x'.repeat(4097) });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.error.code, 'VALIDATION_ERROR');

  const badJson = await request(app)
    .post('/api/v1/messages')
    .set('x-tenant-id', 'tenant-a')
    .set('content-type', 'application/json')
    .send('{"tenantId":');
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error.code, 'INVALID_JSON');
});

test('payload tenantId must match the authenticated tenant header', async () => {
  const response = await createMessage({ tenantId: 'tenant-b' }, 'tenant-a');
  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'TENANT_MISMATCH');

  const noHeader = await request(app)
    .post('/api/v1/messages')
    .send({ tenantId: 'tenant-a', conversationId: 'conv-100', to: '+919876543210', text: 'hi' });
  assert.equal(noHeader.status, 401);
  assert.equal(noHeader.body.error.code, 'TENANT_REQUIRED');
});

test('conversation history is chronological, paginated, and tenant-scoped', async () => {
  const created = [];
  for (let index = 0; index < 5; index += 1) {
    const response = await createMessage({ conversationId: 'conv-page', text: `message ${index}` });
    assert.equal(response.status, 201);
    created.push(response.body.message.id);
  }

  const first = await request(app)
    .get('/api/v1/conversations/conv-page/messages?limit=2')
    .set('x-tenant-id', 'tenant-a');
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.items.map((item) => item.id), created.slice(0, 2));
  assert.ok(first.body.nextCursor);

  const second = await request(app)
    .get(`/api/v1/conversations/conv-page/messages?limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`)
    .set('x-tenant-id', 'tenant-a');
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.items.map((item) => item.id), created.slice(2, 4));
  assert.ok(second.body.nextCursor);

  const third = await request(app)
    .get(`/api/v1/conversations/conv-page/messages?limit=2&cursor=${encodeURIComponent(second.body.nextCursor)}`)
    .set('x-tenant-id', 'tenant-a');
  assert.equal(third.status, 200);
  assert.deepEqual(third.body.items.map((item) => item.id), created.slice(4));
  assert.equal(third.body.nextCursor, null);

  const otherTenant = await request(app)
    .get('/api/v1/conversations/conv-page/messages')
    .set('x-tenant-id', 'tenant-b');
  assert.equal(otherTenant.status, 200);
  assert.deepEqual(otherTenant.body.items, []);

  const badCursor = await request(app)
    .get('/api/v1/conversations/conv-page/messages?cursor=not-a-cursor')
    .set('x-tenant-id', 'tenant-a');
  assert.equal(badCursor.status, 400);
  assert.equal(badCursor.body.error.code, 'INVALID_CURSOR');
});

test('GET message returns status and hides other tenants messages', async () => {
  const created = await createMessage({ conversationId: 'conv-read' });
  const messageId = created.body.message.id;

  const own = await request(app).get(`/api/v1/messages/${messageId}`).set('x-tenant-id', 'tenant-a');
  assert.equal(own.status, 200);
  assert.equal(own.body.message.id, messageId);
  assert.equal(own.body.message.status, 'QUEUED');

  const other = await request(app).get(`/api/v1/messages/${messageId}`).set('x-tenant-id', 'tenant-b');
  assert.equal(other.status, 404);

  const unknown = await request(app).get('/api/v1/messages/msg_missing').set('x-tenant-id', 'tenant-a');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'MESSAGE_NOT_FOUND');
});

test('webhook advances status and a repeated eventId is applied once', async () => {
  const created = await createMessage({ conversationId: 'conv-hook' });
  const messageId = created.body.message.id;
  const occurredAt = '2026-10-16T08:30:00.000Z';

  const sent = await sendWebhook({ eventId: 'evt-sent-1', messageId, status: 'SENT', occurredAt });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.applied, true);
  assert.equal(sent.body.duplicate, false);
  assert.equal(sent.body.message.status, 'SENT');
  assert.equal(sent.body.message.sentAt, occurredAt);

  const retry = await sendWebhook({ eventId: 'evt-sent-1', messageId, status: 'READ', occurredAt: '2026-10-16T09:00:00.000Z' });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.duplicate, true);
  assert.equal(retry.body.applied, true);
  assert.equal(retry.body.ignoredReason, 'DUPLICATE_EVENT');
  assert.equal(retry.body.message.status, 'SENT');

  const stored = await request(app).get(`/api/v1/messages/${messageId}`).set('x-tenant-id', 'tenant-a');
  assert.equal(stored.body.message.status, 'SENT');
  assert.equal(stored.body.message.readAt, null);
  assert.equal(eventCount(), 1);
});

test('out-of-order events cannot move a message backwards', async () => {
  const created = await createMessage({ conversationId: 'conv-order' });
  const messageId = created.body.message.id;

  const delivered = await sendWebhook({
    eventId: 'evt-delivered',
    messageId,
    status: 'DELIVERED',
    occurredAt: '2026-10-16T10:00:00.000Z',
  });
  assert.equal(delivered.body.applied, true);
  assert.equal(delivered.body.message.status, 'DELIVERED');
  assert.equal(delivered.body.message.deliveredAt, '2026-10-16T10:00:00.000Z');

  const staleSent = await sendWebhook({
    eventId: 'evt-late-sent',
    messageId,
    status: 'SENT',
    occurredAt: '2026-10-16T09:00:00.000Z',
  });
  assert.equal(staleSent.status, 200);
  assert.equal(staleSent.body.applied, false);
  assert.equal(staleSent.body.ignoredReason, 'STATUS_NOT_ADVANCED');
  assert.equal(staleSent.body.message.status, 'DELIVERED');

  const read = await sendWebhook({
    eventId: 'evt-read',
    messageId,
    status: 'READ',
    occurredAt: '2026-10-16T11:00:00.000Z',
  });
  assert.equal(read.body.applied, true);
  assert.equal(read.body.message.status, 'READ');
  assert.equal(read.body.message.statusUpdatedAt, '2026-10-16T11:00:00.000Z');
});

test('FAILED is ignored once a message is DELIVERED or READ', async () => {
  const created = await createMessage({ conversationId: 'conv-failure' });
  const messageId = created.body.message.id;

  const failed = await sendWebhook({
    eventId: 'evt-failed-early',
    messageId,
    status: 'FAILED',
    occurredAt: '2026-10-16T08:00:00.000Z',
  });
  assert.equal(failed.body.applied, true);
  assert.equal(failed.body.message.status, 'FAILED');

  const delivered = await sendWebhook({
    eventId: 'evt-delivered-after-failure',
    messageId,
    status: 'DELIVERED',
    occurredAt: '2026-10-16T09:00:00.000Z',
  });
  assert.equal(delivered.body.applied, false);
  assert.equal(delivered.body.message.status, 'FAILED');
});

test('webhook validation and unknown message IDs return clear 4xx responses', async () => {
  const created = await createMessage({ conversationId: 'conv-invalid' });
  const messageId = created.body.message.id;
  const before = eventCount();

  const badStatus = await sendWebhook({ eventId: 'evt-bad-1', messageId, status: 'OPENED', occurredAt: '2026-10-16T08:30:00.000Z' });
  assert.equal(badStatus.status, 400);
  assert.equal(badStatus.body.error.code, 'VALIDATION_ERROR');

  const badDate = await sendWebhook({ eventId: 'evt-bad-2', messageId, status: 'SENT', occurredAt: 'not-a-date' });
  assert.equal(badDate.status, 400);

  const missingEventId = await sendWebhook({ messageId, status: 'SENT', occurredAt: '2026-10-16T08:30:00.000Z' });
  assert.equal(missingEventId.status, 400);

  const unknownMessage = await sendWebhook({
    eventId: 'evt-unknown',
    messageId: 'msg_does_not_exist',
    status: 'SENT',
    occurredAt: '2026-10-16T08:30:00.000Z',
  });
  assert.equal(unknownMessage.status, 404);
  assert.equal(unknownMessage.body.error.code, 'MESSAGE_NOT_FOUND');
  assert.equal(eventCount(), before);
});

test('GET /health reports database connectivity', async () => {
  const response = await request(app).get('/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ok');
  assert.equal(response.body.checks.database, 'ok');
});

test('messages persist across a database restart', async () => {
  const created = await createMessage({ conversationId: 'conv-restart', text: 'persisted message' });
  const messageId = created.body.message.id;

  closeDb();
  initDb();

  const response = await request(app).get(`/api/v1/messages/${messageId}`).set('x-tenant-id', 'tenant-a');
  assert.equal(response.status, 200);
  assert.equal(response.body.message.text, 'persisted message');
  assert.equal(response.body.message.status, 'QUEUED');
});
