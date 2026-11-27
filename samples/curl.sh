#!/usr/bin/env bash
# Sample requests for the messaging API. Run the server first (npm start).
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
TENANT="${TENANT:-tenant-a}"

echo "--- health"
curl -s "$BASE_URL/health"

echo
echo "--- create message"
CREATE_RESPONSE=$(curl -s -X POST "$BASE_URL/api/v1/messages" \
  -H 'content-type: application/json' \
  -H "x-tenant-id: $TENANT" \
  -d '{
    "tenantId": "tenant-a",
    "conversationId": "conv-100",
    "to": "+919876543210",
    "text": "Your order has shipped"
  }')
echo "$CREATE_RESPONSE"

MESSAGE_ID=$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).message.id)' "$CREATE_RESPONSE")
echo
echo "message id: $MESSAGE_ID"

echo
echo "--- list conversation history"
curl -s "$BASE_URL/api/v1/conversations/conv-100/messages?limit=20" \
  -H "x-tenant-id: $TENANT"

echo
echo "--- read message status"
curl -s "$BASE_URL/api/v1/messages/$MESSAGE_ID" \
  -H "x-tenant-id: $TENANT"

echo
echo "--- webhook: SENT"
curl -s -X POST "$BASE_URL/api/v1/webhooks/provider" \
  -H 'content-type: application/json' \
  -d "{
    \"eventId\": \"evt-001\",
    \"messageId\": \"$MESSAGE_ID\",
    \"status\": \"SENT\",
    \"occurredAt\": \"2026-10-16T08:30:00.000Z\"
  }"

echo
echo "--- webhook: retry of evt-001 (idempotent, no second effect)"
curl -s -X POST "$BASE_URL/api/v1/webhooks/provider" \
  -H 'content-type: application/json' \
  -d "{
    \"eventId\": \"evt-001\",
    \"messageId\": \"$MESSAGE_ID\",
    \"status\": \"READ\",
    \"occurredAt\": \"2026-10-16T08:30:00.000Z\"
  }"

echo
echo "--- webhook: DELIVERED"
curl -s -X POST "$BASE_URL/api/v1/webhooks/provider" \
  -H 'content-type: application/json' \
  -d "{
    \"eventId\": \"evt-002\",
    \"messageId\": \"$MESSAGE_ID\",
    \"status\": \"DELIVERED\",
    \"occurredAt\": \"2026-10-16T08:31:00.000Z\"
  }"

echo
echo "--- webhook: stale SENT arriving late (ignored, status stays DELIVERED)"
curl -s -X POST "$BASE_URL/api/v1/webhooks/provider" \
  -H 'content-type: application/json' \
  -d "{
    \"eventId\": \"evt-003\",
    \"messageId\": \"$MESSAGE_ID\",
    \"status\": \"SENT\",
    \"occurredAt\": \"2026-10-16T08:29:00.000Z\"
  }"

echo
