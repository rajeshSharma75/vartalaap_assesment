const { z } = require('zod');
const config = require('../config');

const tenantId = z
  .string()
  .trim()
  .min(1, 'tenantId is required')
  .max(64, 'tenantId must be at most 64 characters')
  .regex(/^[A-Za-z0-9_-]+$/, 'tenantId may only contain letters, digits, "_" and "-"');

const messageText = z
  .string()
  .min(1, 'text is required')
  .max(config.maxTextLength, `text must be at most ${config.maxTextLength} characters`);

const createMessageSchema = z.object({
  tenantId,
  conversationId: z
    .string()
    .trim()
    .min(1, 'conversationId is required')
    .max(128, 'conversationId must be at most 128 characters'),
  to: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{6,14}$/, 'to must be an E.164 phone number, for example +919876543210'),
  text: messageText,
});

const occurredAt = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'occurredAt must be a valid ISO 8601 timestamp')
  .transform((value) => new Date(value).toISOString());

const webhookEventSchema = z.object({
  eventId: z
    .string()
    .trim()
    .min(1, 'eventId is required')
    .max(128, 'eventId must be at most 128 characters'),
  messageId: z
    .string()
    .trim()
    .min(1, 'messageId is required')
    .max(128, 'messageId must be at most 128 characters'),
  status: z.enum(['SENT', 'DELIVERED', 'READ', 'FAILED'], {
    message: 'status must be one of SENT, DELIVERED, READ, FAILED',
  }),
  occurredAt,
});

const messageId = z.string().trim().min(1, 'messageId is required').max(64);

const conversationId = z
  .string()
  .trim()
  .min(1, 'conversationId is required')
  .max(128, 'conversationId must be at most 128 characters');

const paginationSchema = z.object({
  limit: z.coerce
    .number()
    .int('limit must be an integer')
    .min(1, 'limit must be at least 1')
    .max(config.maxPageLimit, `limit must be at most ${config.maxPageLimit}`)
    .default(config.defaultPageLimit),
  cursor: z.string().min(1, 'cursor must not be empty').optional(),
});

module.exports = {
  createMessageSchema,
  webhookEventSchema,
  messageId,
  conversationId,
  paginationSchema,
  tenantId,
};
