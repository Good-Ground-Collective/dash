import { z } from 'zod';

import { UnreadableAnswerError } from '#src/errors.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';

export const toolCallGuardPropsSchema = z.object({
  log: z.custom<HookLog>(),
});

export type ToolCallGuardProps = z.input<typeof toolCallGuardPropsSchema>;

/** Turns whatever a tool throws into a reply the agent can read, and the cause into a line in `hooks.log`, since stdout carries protocol messages only. */
export class ToolCallGuard {
  private readonly log: HookLog;

  constructor(props: ToolCallGuardProps) {
    this.log = toolCallGuardPropsSchema.parse(props).log;
  }

  async run<Output>(props: {
    tool: string;
    work: () => Promise<ToolReply<Output>>;
  }): Promise<ToolReply<Output>> {
    try {
      return await props.work();
    } catch (cause) {
      this.log.failure({ event: props.tool, cause, now: new Date() });

      return cause instanceof UnknownSessionError ||
        cause instanceof UnreadableAnswerError
        ? ToolReplies.failure(cause.message)
        : ToolReplies.failure(
            `${props.tool} failed. The cause is in hooks.log on this machine.`,
          );
    }
  }
}
