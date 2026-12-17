import {
  askHuman,
  type AskHumanOutput,
  type FieldProblem,
  QuestionCheck,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { dashFilledFields } from '#src/contracts/dash-filled-fields.js';
import { DeliveryRelay } from '#src/services/delivery-relay/delivery-relay.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { MailboxQuestionPublisher } from '#src/services/question-publisher/question-publisher.js';
import { AgentLinkFiller } from '#src/services/tool-server/agent-link-filler.js';
import { AskHumanReply } from '#src/services/tool-server/ask-human-reply.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import { QuestionCheckSalvage } from '#src/services/tool-server/tool-input/question-check-salvage.js';
import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';

/** The input `ask_human` is advertised with: the standards definition and the fields a hook fills in. */
export const askHumanCallSchema = askHuman.input.extend(dashFilledFields);

export const askHumanToolPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
});

export type AskHumanToolProps = z.input<typeof askHumanToolPropsSchema>;

type AskHumanCall = z.output<typeof askHumanCallSchema>;

const inputProblems = new ToolInputProblems({ schema: askHumanCallSchema });

/**
 * `ask_human`: checks a question, writes it to the session's outbox and returns its ID without
 * waiting. Every problem with a bad call is reported and nothing is written. Once the question
 * is written, nothing that goes wrong afterwards, such as starting the relay, fails the call:
 * the agent would ask again and the owner would see the question twice.
 */
export class AskHumanTool {
  private readonly config: ToolServerConfig;
  private readonly guard: ToolCallGuard;
  private readonly relay: DeliveryRelay;
  private readonly publisher = new MailboxQuestionPublisher();
  private readonly links: AgentLinkFiller;

  constructor(props: AskHumanToolProps) {
    const valid = askHumanToolPropsSchema.parse(props);

    this.config = valid.config;
    this.guard = new ToolCallGuard({ log: valid.log });
    this.relay = new DeliveryRelay({
      config: valid.config.hooks,
      environment: valid.config.environment,
      log: valid.log,
      event: 'mcp-relay',
    });
    this.links = new AgentLinkFiller({
      missions: new FileMissionScopeStore({ config: valid.config.hooks }),
      log: valid.log,
    });
  }

  async call(args: ToolArguments): Promise<ToolReply<AskHumanOutput>> {
    return this.guard.run({
      tool: askHuman.name,
      work: async () => {
        const parsed = askHumanCallSchema.safeParse(args);
        const problems = AskHumanTool.problems(args, parsed);

        if (!parsed.success || problems.length > 0) {
          return ToolReplies.refusal({ tool: askHuman.name, problems });
        }
        return this.ask(parsed.data);
      },
    });
  }

  private async ask(call: AskHumanCall): Promise<ToolReply<AskHumanOutput>> {
    const { sessionId: callSessionId, agentId, cwd, ...question } = call;
    const sessionId = this.config.sessionFor(callSessionId);
    if (sessionId === undefined) {
      throw new UnknownSessionError();
    }

    const published = await this.publisher.publish({
      mailbox: new SessionMailbox({
        root: this.config.hooks.mailboxRoot,
        sessionId,
      }),
      payload: {
        ...question,
        sessionId,
        agentId,
        harness: 'claude-code',
        links: await this.links.fill({ sessionId, cwd, given: question.links }),
      },
      now: new Date(),
    });
    const undelivered = await this.relay.start();

    return ToolReplies.ok({
      text: AskHumanReply.text({ questionId: published.id, undelivered }),
      output: { questionId: published.id },
    });
  }

  /** The schema's problems, and the cross-field problems of whatever the malformed call still says, so one call reports everything wrong with it. */
  private static problems(
    args: ToolArguments,
    parsed: ReturnType<typeof askHumanCallSchema.safeParse>,
  ): FieldProblem[] {
    if (parsed.success) {
      return QuestionCheck.problems(parsed.data);
    }

    return [
      ...inputProblems.in(args),
      ...QuestionCheck.problems(QuestionCheckSalvage.from(args)),
    ];
  }
}
