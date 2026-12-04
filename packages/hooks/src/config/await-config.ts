import { homedir } from 'node:os';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

const environmentSchema = z.object({
  AGENTIC_STATE_DIR: z.string().optional(),
  XDG_STATE_HOME: z.string().optional(),
  CLAUDE_CODE_SESSION_ID: z
    .string()
    .min(1)
    .optional()
    .catch(undefined)
    .describe(
      'Exported by Claude Code to every Bash tool command; unset outside one.',
    ),
});

/** Where `dash-hooks await` looks for an answer: the mailbox root, and the calling session when it is known. */
export class AwaitConfig {
  readonly mailboxRoot: string;
  readonly sessionId: string | undefined;

  constructor(props: { mailboxRoot: string; sessionId?: string | undefined }) {
    this.mailboxRoot = props.mailboxRoot;
    this.sessionId = props.sessionId;
  }

  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): AwaitConfig {
    const env = environmentSchema.parse(environment);

    return new AwaitConfig({
      mailboxRoot: SessionMailbox.root(
        {
          AGENTIC_STATE_DIR: env.AGENTIC_STATE_DIR,
          XDG_STATE_HOME: env.XDG_STATE_HOME,
        },
        homedir(),
      ),
      sessionId: env.CLAUDE_CODE_SESSION_ID,
    });
  }
}
