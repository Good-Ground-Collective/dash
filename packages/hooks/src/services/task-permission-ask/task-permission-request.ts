import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

export const taskPermissionRequestSchema = z.object({
  mailboxRoot: z
    .string()
    .startsWith('/')
    .describe("The folder holding every session's mailbox."),
  sessionId: z.string().min(1).describe('The task session that is asking.'),
  toolName: z.string().min(1).describe('The tool the session wants to run.'),
  input: z
    .record(z.string(), z.json())
    .describe('The input of the tool call, shown to the owner.'),
  toolUseId: z
    .string()
    .min(1)
    .describe(
      'The tool call the question is for. It names the call in the error of a refused question; it is not written into the question.',
    ),
  expiresAt: z
    .date()
    .describe(
      'When the wait ends and the question expires. At most 16 minutes ahead.',
    ),
  links: z
    .custom<NonNullable<AgentQuestion['payload']['links']>>()
    .optional()
    .describe('Where the question comes from, given explicitly.'),
  cwd: z
    .string()
    .min(1)
    .optional()
    .describe('The working folder of the session. Defaults to this process.'),
  signal: z
    .instanceof(AbortSignal)
    .optional()
    .describe('Aborting it withdraws the question.'),
  onWaiting: z
    .custom<(questionId: string) => void | Promise<void>>()
    .optional()
    .describe('Called with the question ID once the question is written.'),
});

export type TaskPermissionAskRequest = z.input<
  typeof taskPermissionRequestSchema
>;

/**
 * How a permission question ended. `message` is the owner's note on a denial. `questionId` is
 * missing when the call ended before a question was written: the signal was already aborted, or
 * `expiresAt` had already passed.
 */
export interface TaskPermissionResult {
  decision: 'allow' | 'deny' | 'expired';
  questionId?: string | undefined;
  message?: string | undefined;
}
