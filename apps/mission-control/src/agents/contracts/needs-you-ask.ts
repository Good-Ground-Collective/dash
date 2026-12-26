import {
  agentArtifactKinds,
  agentArtifactWidths,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const thumbnailsSchema = z
  .object({
    compact: z.string().optional(),
    wide: z.string().optional(),
  })
  .describe(
    'The URL of the thumbnail rendered at each width. A width with no render yet is absent.',
  );

/** An artifact an open question is about, as its newest accepted version shows it. */
export const needsYouAskArtifactSchema = z.object({
  artifactId: z
    .uuid()
    .describe('The `artifactId` the agent chose, which option variants name.'),
  versionId: z
    .uuid()
    .describe(
      'The id of the newest accepted version, which the live frame loads.',
    ),
  title: z.string(),
  kind: z.enum(agentArtifactKinds),
  widths: z.array(z.enum(agentArtifactWidths)),
  version: z
    .number()
    .int()
    .describe('The newest accepted version, which `variants` come from.'),
  versions: z
    .number()
    .int()
    .describe('How many accepted versions the artifact has.'),
  openComments: z
    .number()
    .int()
    .describe('How many of the comments on the artifact are still open.'),
  history: z
    .array(
      z.object({
        version: z.number().int(),
        versionId: z.uuid(),
        variants: z
          .array(
            z.object({
              key: z.string(),
              label: z.string(),
              description: z.string().optional(),
            }),
          )
          .describe('The variants that version offers, in its order.'),
      }),
    )
    .describe(
      'Every accepted version, oldest first, so Studio can load an earlier one with the variants it had.',
    ),
  variants: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      description: z.string().optional(),
      thumbnails: thumbnailsSchema,
    }),
  ),
});

export type NeedsYouAskArtifact = z.infer<typeof needsYouAskArtifactSchema>;

/** An open question an agent asked, shown on the Needs you item that asks the person. */
export const needsYouAskSchema = agentQuestion.payload
  .pick({
    context: true,
    links: true,
    actions: true,
    questions: true,
    blocking: true,
    permission: true,
  })
  .extend({
    questionId: z
      .uuid()
      .describe(
        'The id of the `agent.question` message, which an answer names.',
      ),
    openedAt: z.iso
      .datetime({ offset: true })
      .describe('When the agent asked this question.'),
    mayAnswer: z
      .boolean()
      .optional()
      .describe(
        'Whether the person listing may answer a permission ask. Absent on any other question, and on events, which reach only the agent’s owner: a missing value means they may.',
      ),
    artifacts: z
      .array(needsYouAskArtifactSchema)
      .optional()
      .describe(
        'The artifacts the question is about, once accepted. Absent when it has none. Each option names the variant it picks in `variant`.',
      ),
  });

export type NeedsYouAsk = z.infer<typeof needsYouAskSchema>;
