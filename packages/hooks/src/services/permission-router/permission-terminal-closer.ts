import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { QuestionClosing } from '#src/services/question-closing/question-closing.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';
import { ToolCallFingerprint } from '#src/services/permission-router/tool-call/tool-call-fingerprint.js';
import { toolCallInputSchema } from '#src/services/permission-router/tool-call/tool-call-input.js';

const permissionTerminalCloserPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the closing answer is published.'),
});

export type PermissionTerminalCloserProps = z.input<
  typeof permissionTerminalCloserPropsSchema
>;

/**
 * Closes a permission ask in Dash once its tool has run. Answering Yes at the terminal does not
 * stop the waiting hook, so the tool's own `PostToolUse` (or `PostToolUseFailure`, for a tool that
 * failed) is how Dash learns the prompt is settled. The ask closes as answered in the terminal and
 * records no choice, since the person may have chosen more than "Allow once". The hook is told by
 * a mark on disk and then ends without withdrawing. The tool call is found by its fingerprint
 * alone, so a call that matches no ask, or more than one, closes nothing.
 */
export class PermissionTerminalCloser {
  private readonly config: HooksConfig;
  private readonly closing: QuestionClosing;
  private readonly pending: PendingPermissions;

  constructor(props: PermissionTerminalCloserProps) {
    const valid = permissionTerminalCloserPropsSchema.parse(props);

    this.config = valid.config;
    this.closing = new QuestionClosing({ writer: valid.writer });
    this.pending = new PendingPermissions({ config: valid.config });
  }

  /** True when this invocation closed an ask, so the caller should start the relay. */
  async close(invocation: {
    command: string | undefined;
    harness: HookHarness;
    stdin: string;
  }): Promise<boolean> {
    if (
      invocation.harness !== 'claude-code' ||
      invocation.command === undefined ||
      !PermissionTerminalCloser.COMMANDS.has(invocation.command)
    ) {
      return false;
    }

    const call = toolCallInputSchema.safeParse(invocation.stdin.trim());
    if (!call.success) {
      return false;
    }
    const questionId = await this.pending.claim({
      sessionId: call.data.sessionId,
      fingerprint: ToolCallFingerprint.of(call.data),
    });
    if (questionId === undefined) {
      return false;
    }

    await this.closing.answeredInTerminal({
      questionId,
      sessionId: call.data.sessionId,
      mailbox: new SessionMailbox({
        root: this.config.mailboxRoot,
        sessionId: call.data.sessionId,
      }),
    });
    return true;
  }

  static readonly COMMANDS: ReadonlySet<string> = new Set([
    'post-tool-use',
    'post-tool-use-failure',
  ]);
}
