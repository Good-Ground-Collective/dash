import {
  askHuman,
  type AskHumanOutput,
  type FieldProblem,
  QuestionCheck,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { RelayConfig } from '#src/config/relay-config.js';
import { ToolServerConfig } from '#src/config/tool-server-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxQuestionPublisher } from '#src/services/question-publisher/question-publisher.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';
import {
  AskHumanReply,
  type UndeliveredReason,
} from '#src/services/tool-server/ask-human-reply.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import { dashFilledFields } from '#src/services/tool-server/tool-input/dash-filled-fields.js';
import { QuestionCheckSalvage } from '#src/services/tool-server/tool-input/question-check-salvage.js';
import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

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
  private readonly log: HookLog;
  private readonly guard: ToolCallGuard;
  private readonly publisher = new MailboxQuestionPublisher();

  constructor(props: AskHumanToolProps) {
    const valid = askHumanToolPropsSchema.parse(props);

    this.config = valid.config;
    this.log = valid.log;
    this.guard = new ToolCallGuard({ log: valid.log });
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
        links: AskHumanTool.links({ cwd, given: question.links }),
      },
      now: new Date(),
    });
    const undelivered = await this.startRelay();

    return ToolReplies.ok({
      text: AskHumanReply.text({ questionId: published.id, undelivered }),
      output: { questionId: published.id },
    });
  }

  /**
   * Starts the relay when one has to run, and says why nothing will deliver the question when
   * that is so. A failure here is logged and never fails the call, since the question is already
   * written.
   */
  private async startRelay(): Promise<UndeliveredReason> {
    const loaded = await this.loadRelayConfig();
    const props = {
      config: this.config.hooks,
      relayConfig: loaded.relayConfig,
    };

    try {
      RelayLauncher.startIfNeeded({
        ...props,
        executable: process.execPath,
        args: [...process.execArgv, process.argv[1] ?? ''],
      });
    } catch (cause) {
      this.log.failure({ event: 'mcp-relay', cause, now: new Date() });
      return 'relay-not-started';
    }
    if (RelayLauncher.canDeliver(props)) {
      return undefined;
    }
    if (loaded.invalid) {
      return 'invalid-configuration';
    }

    return RelayLauncher.readiness(props) === 'halted'
      ? 'halted'
      : 'unconfigured';
  }

  /** The relay's configuration, or none when it is missing or invalid; an invalid one is logged, as the hooks do. */
  private async loadRelayConfig(): Promise<{
    relayConfig: RelayConfig | undefined;
    invalid: boolean;
  }> {
    try {
      return {
        relayConfig: await RelayConfig.load(this.config.environment),
        invalid: false,
      };
    } catch (cause) {
      this.log.failure({ event: 'mcp-relay', cause, now: new Date() });
      return { relayConfig: undefined, invalid: true };
    }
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

  /** The repository and branch of the agent's folder, under whatever links the agent gave. The folder's branch only goes with the folder's own repository. */
  private static links(props: {
    cwd: string | undefined;
    given: AskHumanCall['links'];
  }): AskHumanCall['links'] {
    const workspace = WorkspaceProbe.describe(props.cwd);
    const given = props.given ?? {};
    const inFolderRepository =
      given.repository === undefined ||
      given.repository === workspace?.repository;
    const links = {
      ...given,
      repository: given.repository ?? workspace?.repository,
      branch:
        given.branch ?? (inFolderRepository ? workspace?.branch : undefined),
    };

    return Object.values(links).some((value) => value !== undefined)
      ? links
      : undefined;
  }
}
