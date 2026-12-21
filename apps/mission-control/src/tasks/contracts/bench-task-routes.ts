import { z } from 'zod';

import { agentIdentifierSchema } from '#src/auth/contracts/service-account.ts';

export const benchTasksParamsSchema = z.object({
  benchId: agentIdentifierSchema.describe(
    "The bench's service account id. A key may use only its own bench's tasks.",
  ),
});

export const benchTaskParamsSchema = benchTasksParamsSchema.extend({
  taskId: z.uuid().describe('The task, as listed in the offers.'),
});

export const benchTaskOffersSchema = z.object({
  offers: z.array(z.object({ taskId: z.uuid(), queuedAt: z.iso.datetime() })),
  held: z.array(z.object({ taskId: z.uuid(), claimId: z.uuid() })),
});

export const benchTaskLeaseBodySchema = z.object({
  claimId: z.uuid().describe('The claim the bench was given for the task.'),
});

export const benchTaskLeaseSchema = z.object({
  leaseExpiresAt: z.iso.datetime(),
  cancelRequested: z
    .boolean()
    .describe('True once the owner asked to cancel, so the bench stops it.'),
});
