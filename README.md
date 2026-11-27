# Multi-Tenant Messaging API

A small REST API for a simplified multi-tenant messaging platform. Tenants create outbound messages, and an external provider reports delivery progress through an idempotent webhook. Events may be retried or arrive out of order; duplicate events must not create duplicate business effects.

No frontend and no real WhatsApp/Meta integration is included. Webhooks are simulated with `curl` (see [samples/curl.sh](samples/curl.sh)).

## Stack

- Node.js 22.5+ (tested on Node 24) with Express 5
- SQLite through Node's built-in `node:sqlite` driver (persistent file, no native build step)
- Zod for request validation
- `node:test` + Supertest for automated tests



## Setup

```bash
npm install
cp .env.example .env      # optional: defaults work without it
npm run migrate           # creates ./data/app.db and applies migrations
npm start                 # http://localhost:3000
```

Migrations also run automatically on server startup, so `npm run migrate` is optional for a fresh checkout; it is useful to prepare or inspect the database explicitly. The SQLite file is persistent and survives restarts.

Run the tests:

```bash
npm test
```

Run the sample requests against a running server:

```bash
bash samples/curl.sh
```



### Environment variables

All variables are optional and documented in [.env.example](.env.example).


| Variable                  | Default         | Purpose                                          |
| ------------------------- | --------------- | ------------------------------------------------ |
| `PORT`                    | `3000`          | HTTP port                                        |
| `NODE_ENV`                | `development`   | Environment name                                 |
| `DATABASE_PATH`           | `./data/app.db` | SQLite file path                                 |
| `MAX_MESSAGE_TEXT_LENGTH` | `4096`          | Maximum `text` length in characters              |
| `MAX_PAGE_LIMIT`          | `100`           | Largest allowed `limit` for conversation history |




## API

All responses are JSON. Errors use a consistent shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid request payload", "details": [{ "field": "text", "message": "text is required" }] } }
```

`details` is only present for validation errors.

### Authentication / tenant isolation assumption

For this exercise every request to `/api/v1/messages` and `/api/v1/conversations/...` must send an `x-tenant-id` header. It represents the tenant already authenticated by an upstream gateway; this service does not implement login, API keys, or token verification.

- A missing or malformed header returns `401` / `400`.
- `POST /api/v1/messages` also takes `tenantId` in the body, and it must equal the header, otherwise `403 TENANT_MISMATCH`.
- Every read is scoped by the header tenant. A message belonging to another tenant is reported as `404` rather than `403`, so message existence is not leaked.
- `POST /api/v1/webhooks/provider` is a public provider endpoint and is not tenant-scoped (a real deployment would verify a provider signature here).



### Create a message

`POST /api/v1/messages`

```bash
curl -X POST http://localhost:3000/api/v1/messages \
  -H 'content-type: application/json' \
  -H 'x-tenant-id: tenant-a' \
  -d '{"tenantId":"tenant-a","conversationId":"conv-100","to":"+919876543210","text":"Your order has shipped"}'
```

Validation: `tenantId` 1–64 chars (`[A-Za-z0-9_-]`), `conversationId` 1–128 chars, `to` an E.164 number, `text` 1–`MAX_MESSAGE_TEXT_LENGTH` chars.

`201 Created`:

```json
{
  "message": {
    "id": "msg_5d7f0f56-1f5a-4d80-9718-91f6f2a7c3c9",
    "tenantId": "tenant-a",
    "conversationId": "conv-100",
    "to": "+919876543210",
    "text": "Your order has shipped",
    "status": "QUEUED",
    "createdAt": "2026-10-16T08:00:00.000Z",
    "updatedAt": "2026-10-16T08:00:00.000Z",
    "statusUpdatedAt": "2026-10-16T08:00:00.000Z",
    "sentAt": null,
    "deliveredAt": null,
    "readAt": null,
    "failedAt": null
  }
}
```



### Conversation history

`GET /api/v1/conversations/:conversationId/messages?limit=20&cursor=...`

Returns messages in stable chronological order (creation order), scoped to `x-tenant-id`. `limit` defaults to 20 and is capped at `MAX_PAGE_LIMIT` (100). Follow `nextCursor` until it is `null`; the cursor is an opaque base64url value and is only valid for the same conversation and tenant.

```json
{ "items": [ { "id": "msg_...", "status": "QUEUED", "...": "..." } ], "nextCursor": "MTI" }
```

An invalid cursor returns `400 INVALID_CURSOR`.

### Read message status

`GET /api/v1/messages/:messageId` with `x-tenant-id`.

Returns `{ "message": { ... } }` including `status` and the relevant timestamps. Unknown IDs and other tenants' messages return `404 MESSAGE_NOT_FOUND`.

### Provider webhook

`POST /api/v1/webhooks/provider`

```bash
curl -X POST http://localhost:3000/api/v1/webhooks/provider \
  -H 'content-type: application/json' \
  -d '{"eventId":"evt-001","messageId":"msg_...","status":"DELIVERED","occurredAt":"2026-10-16T08:30:00.000Z"}'
```

Payload: `eventId` (1–128 chars), `messageId`, `status` (`SENT | DELIVERED | READ | FAILED`), `occurredAt` (valid ISO 8601). Invalid payloads return `400 VALIDATION_ERROR`; an unknown `messageId` returns `404 MESSAGE_NOT_FOUND` and stores nothing (the provider may retry after the message exists).

`200 OK`:

```json
{
  "eventId": "evt-001",
  "messageId": "msg_...",
  "duplicate": false,
  "applied": true,
  "outcome": "APPLIED",
  "ignoredReason": null,
  "message": { "id": "msg_...", "status": "DELIVERED", "deliveredAt": "2026-10-16T08:30:00.000Z", "...": "..." }
}
```

- Repeated `eventId`: `duplicate: true`, `ignoredReason: "DUPLICATE_EVENT"`, no new event row and no second effect. `applied` reflects whether the original event was applied.
- Event accepted but stale/redundant: `applied: false`, `outcome: "IGNORED"`, `ignoredReason: "STATUS_NOT_ADVANCED"`. The event is still recorded once for auditability.



### Health

`GET /health`

```json
{ "status": "ok", "timestamp": "2026-10-16T08:00:00.000Z", "uptimeSeconds": 42, "checks": { "database": "ok" } }
```

Runs `SELECT 1` against SQLite. On database failure it returns `503` with `checks.database: "unavailable"`. No connection details or secrets are exposed.

## Data model

`migrations/001_init.sql` is applied in order and tracked in `schema_migrations`.

**messages**


| Column                                            | Notes                                                  |
| ------------------------------------------------- | ------------------------------------------------------ |
| `seq`                                             | Integer primary key, internal stable ordering / cursor |
| `id`                                              | Public message ID (`msg_<uuid>`), unique               |
| `tenant_id`, `conversation_id`                    | Tenant and conversation scope                          |
| `recipient`                                       | E.164 destination                                      |
| `text`                                            | Message body                                           |
| `status`                                          | `QUEUED`, `SENT`, `DELIVERED`, `READ`, `FAILED`        |
| `created_at`, `updated_at`, `status_updated_at`   | UTC ISO 8601                                           |
| `sent_at`, `delivered_at`, `read_at`, `failed_at` | Set when that status is applied                        |


**webhook_events**


| Column                                               | Notes                                       |
| ---------------------------------------------------- | ------------------------------------------- |
| `event_id`                                           | Unique, enforces idempotency                |
| `message_id`, `status`, `occurred_at`, `received_at` | Event data                                  |
| `outcome`                                            | `APPLIED` or `IGNORED`, for audit/debugging |




## Status transitions and out-of-order handling

Allowed progression: `QUEUED → SENT → DELIVERED → READ`.

- An event is applied only when it moves the message strictly forward.
- `FAILED` is accepted only from `QUEUED` or `SENT`. Once `DELIVERED`/`READ`, a later `FAILED` is ignored as stale.
- Equal, older, or backward events are recorded in `webhook_events` with `IGNORED` and do not modify the message. Example: `SENT` arriving after `DELIVERED` leaves the message `DELIVERED`.
- `FAILED` is terminal: no later status can move a failed message forward. This is a deliberate simplification; a real provider might allow a retry flow that resets `FAILED` to `QUEUED`.
- Ordering is enforced by status rank, not by `occurredAt`, so provider clock skew cannot corrupt the state machine. `occurredAt` is stored and used for the per-status timestamp.



## Idempotency

`event_id` is `UNIQUE`. The webhook handler opens a `BEGIN IMMEDIATE` transaction and, in one unit of work:

1. Looks up `eventId`; if it already exists, returns the duplicate response without writes.
2. Loads the message; if missing, returns `404` without storing the event.
3. Inserts the event row with its outcome.
4. If the transition is allowed, updates the message status and timestamp.

The transaction commits before the `200` is returned, so every acknowledged event (and its effect) is durable. If the process crashes mid-transaction, SQLite rolls back and the provider's retry can safely be applied. A retry with the same `eventId` cannot apply twice because the unique constraint/row check happens inside the same transaction.

## Logging

Each request is logged as one JSON line with method, path, status, duration, and a correlation ID. The ID comes from `x-request-id` when provided (and is echoed in the response), otherwise a UUID is generated. Bodies, message text, and tenant secrets are never logged. Unhandled errors are logged with stack traces; clients receive a generic `500 INTERNAL_ERROR`.

## Assumptions, trade-offs, limitations

- `x-tenant-id` is trusted as already authenticated by an upstream gateway. Real auth/authorization, API keys, and rate limiting are out of scope.
- The provider webhook is unauthenticated. A production deployment must verify a provider signature or shared secret.
- Webhook work is processed synchronously inside the HTTP request and its SQLite transaction. There is no broker, background worker, retry/backoff, or dead-letter queue. Acknowledgement therefore implies the business effect is already committed; provider retries cover transient `5xx` responses. For higher volume, the endpoint should record the event and enqueue a job (e.g. SQS/Kafka), with a worker applying transitions idempotently, retries, and a DLQ.
- SQLite with WAL is fine for a single instance and this exercise. At scale, use PostgreSQL and enforce atomic transitions with a conditional `UPDATE ... WHERE status_rank < ?` (or `SELECT ... FOR UPDATE` / optimistic version column) so concurrent workers cannot go backwards.
- Pagination uses a keyset cursor (`seq > cursor`) rather than offsets, so results stay stable if new messages arrive while paging. Ordering is creation order; message creation is serialized by SQLite's autoincrement, so equal timestamps do not cause skipped/duplicated rows.
- Events are recorded even when ignored, which costs storage but makes ordering and provider retries auditable.
- `BEGIN IMMEDIATE` gives write serialization on SQLite; multi-instance deployments need a shared database.
- No message sending, scheduling, or provider delivery is implemented; messages stay `QUEUED` until a webhook advances them.



## Stretch goals covered

- Atomic status updates and duplicate-event handling through transactions.
- Structured JSON logs with correlation IDs.
- Persistence, migrations, automated tests, and documented trade-offs.

Docker Compose, a real queue, and metrics are intentionally not included.

## Tests

`npm test` runs 11 tests covering:

- message creation and consistent response fields
- validation failures, invalid JSON, oversized text
- tenant mismatch / missing tenant header
- chronological pagination with cursors and tenant isolation
- read endpoint and cross-tenant `404`
- duplicate `eventId` applied once
- out-of-order event rejected
- `FAILED` after delivery ignored
- webhook validation and unknown message
- health check with database connectivity
- persistence across a database close/reopen (restart simulation)

