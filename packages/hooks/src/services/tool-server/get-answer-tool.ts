import {
  getAnswer,
  type GetAnswerOutput,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { AnswerReader } from '#src/services/answer-reader/answer-reader.js';
import type { AnswerOutcome } from '#src/services/answer-waiter/answer-outcome.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import { dashFilledFields } from '#src/services/tool-server/tool-input/dash-filled-fields.js';
import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';

/** The input `get_answer` is advertised with: the standards definition and the fields a hook fills in. */
export const getAnswerCallSchema = getAnswer.input.extend(dashFilledFields);

export const getAnswerToolPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
});

export type GetAnswerToolProps = z.input<typeof getAnswerToolPropsSchema>;

const inputProblems = new ToolInputProblems({ schema: getAnswerCallSchema });

/**
 * `get_answer`: looks once for the answer to a question and says whether it is still open. The
 * answer file stays where it is, so asking again gives the same result, and the existing clean-up
 * removes it later. It looks in the named or startup session's inbox first and prefers that file,
 * then in every other session's, as `dash-hooks await` does.
 */
export class GetAnswerTool {
  private readonly config: ToolServerConfig;
  private readonly guard: ToolCallGuard;

  constructor(props: GetAnswerToolProps) {
    const valid = getAnswerToolPropsSchema.parse(props);

    this.config = valid.config;
    this.guard = new ToolCallGuard({ log: valid.log });
  }

  async call(args: ToolArguments): Promise<ToolReply<GetAnswerOutput>> {
    return this.guard.run({
      tool: getAnswer.name,
      work: async () => {
        const parsed = getAnswerCallSchema.safeParse(args);

        if (!parsed.success) {
          return ToolReplies.refusal({
            tool: getAnswer.name,
            problems: inputProblems.in(args),
          });
        }
        return this.read(parsed.data);
      },
    });
  }

  private async read(call: {
    questionId: string;
    sessionId?: string | undefined;
  }): Promise<ToolReply<GetAnswerOutput>> {
    const { questionId } = call;
    const outcome = await this.find({
      questionId,
      sessionId: this.config.sessionFor(call.sessionId),
    });

    if (outcome.status !== 'answered' && outcome.status !== 'refused') {
      return ToolReplies.ok({
        text: `Question ${questionId} is still open: nobody has settled it yet. If you are not already waiting for it, run \`dash-hooks await ${questionId}\` as a background command, and carry on with other work.`,
        output: { status: 'open' },
      });
    }

    const answer = AnswerReader.read({
      questionId,
      file: outcome.file,
      content: outcome.content,
    });
    const output: GetAnswerOutput = { status: 'closed', answer };

    return ToolReplies.ok({
      text: `Question ${questionId} is closed with outcome ${answer.outcome}.\n${JSON.stringify(output)}`,
      output,
    });
  }

  /** Looks in the session's own inbox first and prefers that file, then in every session's inbox, since the session a question was asked in is not always the one named now. */
  private async find(props: {
    questionId: string;
    sessionId: string | undefined;
  }): Promise<AnswerOutcome> {
    const { questionId, sessionId } = props;
    const { mailboxRoot } = this.config.hooks;
    const own = await new MailboxAnswerWaiter({
      mailboxRoot,
      sessionId,
    }).wait({ questionId, timeoutMs: 0 });

    if (own.status === 'timed-out' && sessionId !== undefined) {
      return new MailboxAnswerWaiter({ mailboxRoot }).wait({
        questionId,
        timeoutMs: 0,
      });
    }

    return own;
  }
}
