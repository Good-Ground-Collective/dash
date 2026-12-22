import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import { agentQuestionActions } from '#src/messages/agent/agent-question-actions.js';
import {
  harnessName,
  identifier,
} from '#src/messages/agent/agent-identifiers.js';

/** The bounded `links` object shared by `agent.question` and `agent.artifact`. Each message adds its own `.optional()` and description. */
export const agentLinks = z.object({
  repository: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe('The repository, such as `owner/name`.'),
  branch: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe('The branch the agent is working on.'),
  ticket: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .describe('The ticket, as a reference such as `#12` or a URL.'),
  epic: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .describe('The epic, as a reference such as `owner/repo#12` or a URL.'),
  initiative: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .describe(
      'The initiative, as a reference such as `owner/repo#12` or a URL.',
    ),
  pullRequest: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .describe('The pull request, as a reference such as `#34` or a URL.'),
});

const artifactId = z.uuid();

const optionLabel = z.string().min(1).max(200);

/** What an agent writes to its mailbox outbox when it needs a person, in `AskUserQuestion` shape. */
export const agentQuestion = new MessageDefinition({
  kind: 'agent.question',
  version: '1.4',
  payload: z.object({
    sessionId: identifier.describe(
      "The harness session. A subagent carries its parent's session ID.",
    ),
    agentId: identifier
      .optional()
      .describe(
        'Set only for a subagent, so readers can roll it up under its parent session.',
      ),
    harness: harnessName.describe(
      'The harness the agent runs in. An open enum: a known value such as `claude-code`, or any lowercase dotted or dashed name.',
    ),
    links: agentLinks
      .optional()
      .describe('Where the question comes from, so a reader can open it.'),
    artifacts: z
      .array(
        z.object({
          artifactId: artifactId.describe(
            'The `artifactId` of an `agent.artifact` this question is about.',
          ),
        }),
      )
      .min(1)
      .max(4)
      .optional()
      .describe(
        'The artifacts the question is about, by reference. Each is sent before or in the same batch as the question; consumers check this.',
      ),
    actions: agentQuestionActions
      .optional()
      .describe(
        'Pages the person is asked to visit before answering, shown as buttons above the options. A reader that does not know this field ignores it.',
      ),
    to: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'Reserved for asking someone other than the owner. Dash ignores it and asks the owner.',
      ),
    context: z
      .string()
      .min(1)
      .max(4000)
      .describe(
        "Markdown for someone who isn't in the session: what the agent is doing and why it needs an answer. Keep paragraphs to two or three sentences and put separate points in bullets.",
      ),
    questions: z
      .array(
        z.object({
          question: z
            .string()
            .min(1)
            .max(2000)
            .describe(
              'The question, complete, in Markdown. Put a short question on the first line, and any detail after a blank line in short paragraphs or bullets. Unique within the message; consumers check this.',
            ),
          header: z
            .string()
            .min(1)
            .max(30)
            .describe('A short label for the question, shown as a chip.'),
          multiSelect: z
            .boolean()
            .default(false)
            .describe('Whether the person can select more than one option.'),
          options: z
            .array(
              z.object({
                label: optionLabel.describe(
                  'The answer as shown. Unique within the question; consumers check this. Never "Other".',
                ),
                description: z
                  .string()
                  .min(1)
                  .max(500)
                  .optional()
                  .describe('What choosing the option means.'),
                preview: z
                  .string()
                  .min(1)
                  .max(4000)
                  .optional()
                  .describe(
                    'Content to compare the options by, such as a code sample or a mockup, shown with the option.',
                  ),
                variant: z
                  .object({
                    artifactId: artifactId.describe(
                      'The artifact the variant belongs to. Must be listed in `artifacts`; consumers check this.',
                    ),
                    key: z
                      .string()
                      .min(1)
                      .max(32)
                      .regex(/^[A-Za-z0-9_-]+$/)
                      .describe(
                        'The `key` of the `agent.artifact` variant that choosing this option picks.',
                      ),
                  })
                  .optional()
                  .describe('The artifact variant this option picks.'),
              }),
            )
            .min(2)
            .max(4)
            .describe(
              'The answers offered. Free text is always available, so "Other" is not listed.',
            ),
          keepDecision: z
            .boolean()
            .optional()
            .describe(
              'Whether the answer to this question is a decision worth keeping.',
            ),
          recommended: optionLabel
            .optional()
            .describe(
              "The agent's suggested answer. Must equal one of this question's option labels; consumers check this.",
            ),
        }),
      )
      .min(1)
      .max(4)
      .describe('One to four questions asked together.'),
    blocking: z
      .boolean()
      .describe(
        'Whether the agent is stopped until it is answered. When false it continues on its own judgment.',
      ),
    toolUseId: identifier
      .optional()
      .describe(
        'The ID of the harness tool call this question mirrors, when it mirrors one.',
      ),
    permission: z
      .object({
        tool: z
          .string()
          .min(1)
          .max(200)
          .describe('The tool the agent wants to run, such as `Bash`.'),
        command: z
          .string()
          .min(1)
          .max(8000)
          .describe(
            'The command or tool input to approve, shown verbatim and never trimmed or reflowed.',
          ),
        cwd: z
          .string()
          .min(1)
          .max(4096)
          .describe('The working directory the tool would run in.'),
        reason: z
          .string()
          .min(1)
          .max(2000)
          .optional()
          .describe('Why the harness or hook is asking, when it said.'),
        expiresAt: z.iso
          .datetime()
          .describe(
            'When the ask stops being answerable, in UTC. Consumers check it is at most 16 minutes after the envelope `emittedAt`.',
          ),
      })
      .optional()
      .describe(
        'Set when the question asks permission to run a tool. It carries exactly one question with the options "Allow once" and "Deny", which readers that do not know this block render as usual. Allow once is the only grant: nothing here creates standing access.',
      ),
  }),
});

export type AgentQuestion = z.infer<typeof agentQuestion.schema>;
