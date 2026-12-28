import { sandboxServiceReply } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

const outcomeSchema = z.discriminatedUnion('outcome', [
  sandboxServiceReply.payload.required({ host: true, port: true }).extend({
    outcome: z.literal('started'),
    reason: z.never().optional(),
    issues: z.never().optional(),
  }),
  sandboxServiceReply.payload.required({ reason: true }).extend({
    outcome: z.literal('refused'),
    host: z.never().optional(),
    port: z.never().optional(),
  }),
]);

/** The text of a reply file: a `sandbox.service-reply` envelope whose payload holds the fields of its outcome and none of the other's. */
export const serviceReplySchema = jsonLineSchema
  .pipe(sandboxServiceReply.schema)
  .transform((envelope) => envelope.payload)
  .pipe(outcomeSchema);
