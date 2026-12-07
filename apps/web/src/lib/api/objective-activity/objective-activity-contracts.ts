import { agentArtifactKinds } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';
import { linkSchema } from '#lib/api/github-account-contracts.ts';

const ticketSchema = z.object({
  label: z.string(),
  url: linkSchema,
});

/** An artifact an agent published for one of the objective's tickets. */
export const objectiveActivityArtifactSchema = z.object({
  artifactId: z.string(),
  title: z.string(),
  kind: z
    .enum(agentArtifactKinds)
    .catch('html')
    .describe(
      'A kind this app was not written for reads as html: not a document.',
    ),
  agent: z.string(),
  ticket: ticketSchema,
  version: z.number().int(),
  openComments: z.number().int(),
  thumbnailUrl: z.string().nullable(),
  variantKey: z.string(),
  widths: z.array(z.enum(['compact', 'wide'])),
  questionId: z.string().nullable(),
  updatedAt: z.coerce.date(),
});

/** An open question that waits on the viewer for one of the objective's tickets. */
export const objectiveActivityWaitingSchema = z.object({
  questionId: z.string(),
  needsYouItemId: z.uuid(),
  question: z.string(),
  agent: z.string(),
  ticket: ticketSchema,
});

/** `GET /objectives/:id/activity`. */
export const objectiveActivitySchema = z.object({
  artifacts: z.array(objectiveActivityArtifactSchema),
  waiting: z.array(objectiveActivityWaitingSchema),
});

export type ObjectiveActivityArtifact = z.infer<
  typeof objectiveActivityArtifactSchema
>;
export type ObjectiveActivityWaiting = z.infer<
  typeof objectiveActivityWaitingSchema
>;
export type ObjectiveActivity = z.infer<typeof objectiveActivitySchema>;
