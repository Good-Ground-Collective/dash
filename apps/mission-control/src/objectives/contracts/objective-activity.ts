import { agentArtifactKinds } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const nodeIdSchema = z.string().min(1).max(200);

export const objectiveActivityParamsSchema = z.object({ id: nodeIdSchema });

const ticketSchema = z.object({
  label: z
    .string()
    .min(1)
    .describe('A GitHub issue as `owner/repo#N`, a Jira issue as its key.'),
  url: z.url(),
});

export const objectiveActivityArtifactSchema = z.object({
  artifactId: z.uuid(),
  title: z.string().min(1),
  kind: z.enum(agentArtifactKinds),
  agent: z
    .string()
    .min(1)
    .describe(
      'The id of the subagent that made it, or the name of the account that reported it when no subagent did.',
    ),
  ticket: ticketSchema,
  version: z.int().positive().describe('The newest accepted version.'),
  openComments: z.int().nonnegative(),
  thumbnailUrl: z
    .url()
    .nullable()
    .describe(
      'The compact render of the first variant, or its wide render for an artifact made only for the wide width. Null while no render has finished.',
    ),
  variantKey: z
    .string()
    .min(1)
    .describe('The first variant, which the sheet opens at.'),
  widths: z
    .array(z.enum(['compact', 'wide']))
    .describe(
      'The widths the shown version declares. Only `wide` means a phone cannot show it live.',
    ),
  questionId: z
    .uuid()
    .nullable()
    .describe(
      'Of the questions the artifact is attached to, the most recently attached one that is open and asked by a Needs you item, which Studio and the sheet can open. Null when there is none.',
    ),
  updatedAt: z.iso
    .datetime({ offset: true })
    .describe('When the shown version was recorded.'),
});

export const objectiveActivityWaitingSchema = z.object({
  questionId: z.uuid(),
  needsYouItemId: z
    .uuid()
    .describe(
      'The Needs you item that asks the question, which opens its card.',
    ),
  question: z.string().min(1).describe('The first question asked.'),
  agent: z
    .string()
    .min(1)
    .describe(
      'The id of the subagent that asked, or the name of the account that reported it when no subagent did.',
    ),
  ticket: ticketSchema,
});

/** `GET /objectives/:id/activity`: the artifacts agents published for the objective's tickets and the open questions waiting on the viewer for them. */
export const objectiveActivitySchema = z.object({
  artifacts: z
    .array(objectiveActivityArtifactSchema)
    .max(20)
    .describe('Newest first.'),
  waiting: z.array(objectiveActivityWaitingSchema).describe('Newest first.'),
});

export type ObjectiveActivityArtifact = z.infer<
  typeof objectiveActivityArtifactSchema
>;
export type ObjectiveActivityWaiting = z.infer<
  typeof objectiveActivityWaitingSchema
>;
export type ObjectiveActivityReport = z.infer<typeof objectiveActivitySchema>;
export type ObjectiveTicket = z.infer<typeof ticketSchema>;
