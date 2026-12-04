import { z } from 'zod';

export const sessionMailboxPropsSchema = z.object({
  root: z
    .string()
    .startsWith('/')
    .describe('The mailbox root, as returned by `SessionMailbox.root`.'),
  sessionId: z
    .string()
    .min(1)
    .describe('The harness session ID; any characters, made filename-safe.'),
});

export type SessionMailboxProps = z.input<typeof sessionMailboxPropsSchema>;
