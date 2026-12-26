import { agentArtifactKinds } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

export const needsYouAskOptionSchema = z.object({
  label: z.string(),
  description: z.string().optional(),
  preview: z
    .string()
    .optional()
    .describe('Code or a mockup to compare the options by, in plain text.'),
  variant: z
    .object({ artifactId: z.uuid(), key: z.string() })
    .optional()
    .describe('The artifact variant choosing this option picks.'),
});

export const needsYouAskQuestionSchema = z.object({
  question: z.string(),
  header: z.string().describe('A short label shown as a chip.'),
  multiSelect: z.boolean().default(false),
  options: z.array(needsYouAskOptionSchema),
  recommended: z
    .string()
    .optional()
    .describe('The label of the option the agent suggests.'),
});

export const needsYouAskArtifactSchema = z.object({
  artifactId: z.uuid().describe('The id option variants name.'),
  versionId: z
    .uuid()
    .optional()
    .describe(
      'The id of the newest accepted version, which the live frame loads. Absent from a Mission Control that predates it.',
    ),
  title: z.string(),
  kind: z.enum(agentArtifactKinds),
  widths: z.array(z.enum(['compact', 'wide'])),
  version: z.number().int().describe('The newest accepted version shown.'),
  versions: z.number().int().describe('How many accepted versions there are.'),
  openComments: z
    .number()
    .int()
    .describe('How many comments on the artifact are still open.'),
  history: z
    .array(
      z.object({
        version: z.number().int(),
        versionId: z.uuid(),
        kind: z
          .enum(agentArtifactKinds)
          .optional()
          .describe(
            "The kind of that version. Absent when it matches the artifact's, as a question's history leaves it.",
          ),
        widths: z
          .array(z.enum(['compact', 'wide']))
          .optional()
          .describe(
            "The widths that version declares. Absent when they match the artifact's.",
          ),
        variants: z
          .array(
            z.object({
              key: z.string(),
              label: z.string(),
              description: z.string().optional(),
            }),
          )
          .optional()
          .describe(
            "The variants that version offers. Absent from a Mission Control that predates it, when the newest version's variants stand in.",
          ),
      }),
    )
    .optional()
    .describe(
      'Every accepted version, oldest first, which Studio loads an earlier version from. Absent from a Mission Control that predates it.',
    ),
  variants: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      description: z.string().optional(),
      thumbnails: z
        .object({ compact: z.string().optional(), wide: z.string().optional() })
        .describe('The thumbnail URL at each width, absent until rendered.'),
    }),
  ),
});

/** An open question an agent asked, as Mission Control puts it on the item that asks the person. */
export const needsYouAskSchema = z.object({
  context: z
    .string()
    .describe(
      'Markdown written by the agent, so it is untrusted and shown through a safe subset.',
    ),
  links: z
    .object({
      repository: z.string().optional(),
      branch: z.string().optional(),
      ticket: z.string().optional(),
      epic: z.string().optional(),
      initiative: z.string().optional(),
      pullRequest: z.string().optional(),
    })
    .optional()
    .describe('Where the question comes from.'),
  actions: z
    .array(z.object({ label: z.string(), url: z.string() }))
    .max(4)
    .optional()
    .describe(
      'Pages the agent asks the person to open before answering, shown as buttons above the options. Each url is untrusted, so only an https one is shown. Absent when the ask has none.',
    ),
  questions: z.array(needsYouAskQuestionSchema).min(1).max(4),
  artifacts: z
    .array(needsYouAskArtifactSchema)
    .optional()
    .describe(
      'The accepted artifacts the question is about. Absent when it has none.',
    ),
  blocking: z.boolean(),
  permission: z
    .object({
      tool: z.string(),
      command: z
        .string()
        .describe('The command or tool input, to be shown verbatim.'),
      cwd: z.string(),
      reason: z.string().optional(),
      expiresAt: timestampSchema.describe(
        'When the ask stops being answerable.',
      ),
    })
    .optional()
    .describe(
      'Set when the agent asks permission to run a tool. Answered with a decision, allow once or deny, never with a standing grant.',
    ),
  questionId: z
    .uuid()
    .describe('The id of the `agent.question` message, which an answer names.'),
  openedAt: timestampSchema.describe('When the agent asked this question.'),
  mayAnswer: z
    .boolean()
    .default(true)
    .describe(
      'Whether the viewer may answer it. `false` only for a permission ask of someone else’s agent and work. An absent value means they may.',
    ),
});

export type NeedsYouAskArtifact = z.infer<typeof needsYouAskArtifactSchema>;
export type NeedsYouAskOption = z.infer<typeof needsYouAskOptionSchema>;
export type NeedsYouAskQuestion = z.infer<typeof needsYouAskQuestionSchema>;
export type NeedsYouAsk = z.infer<typeof needsYouAskSchema>;
