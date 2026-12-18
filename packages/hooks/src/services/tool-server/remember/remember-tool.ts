import {
  remember,
  type RememberOutput,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { DeliveryRelay } from '#src/services/delivery-relay/delivery-relay.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { FileMailboxWriter } from '#src/services/mailbox-writer/mailbox-writer.js';
import type { MissionScopeRecord } from '#src/services/mission-scope/mission-scope-record.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import type { NoteVerdict } from '#src/services/tool-server/remember/note-verdict.js';
import { NoteVerdictWaiter } from '#src/services/tool-server/remember/note-verdict-waiter.js';
import {
  type RememberCall,
  rememberCallSchema,
} from '#src/services/tool-server/remember/remember-call.js';
import type { RememberEnvelope } from '#src/services/tool-server/remember/remember-envelope.js';
import { RememberNote } from '#src/services/tool-server/remember/remember-note.js';
import { RememberProblems } from '#src/services/tool-server/remember/remember-problems.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

export const rememberToolPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
  waitLimitMs: z
    .int()
    .nonnegative()
    .default(10_000)
    .describe(
      "How long a call waits for Dash's verdict before it reports the note as queued.",
    ),
});

export type RememberToolProps = z.input<typeof rememberToolPropsSchema>;

const inputProblems = new ToolInputProblems({ schema: rememberCallSchema });

/**
 * `remember`: checks the note, files it under the session's mission or the scope the call gives,
 * writes it to the session's outbox, starts the relay and waits up to the limit to learn whether
 * Dash took it. A call that is missing a field of its kind, holds too much text, or has no scope
 * to file under writes nothing. Once the envelope is written, nothing that goes wrong afterwards
 * fails the call: the agent would remember the note again and the mission would keep it twice.
 * The reply then says the note is queued.
 */
export class RememberTool {
  private readonly config: ToolServerConfig;
  private readonly log: HookLog;
  private readonly waitLimitMs: number;
  private readonly guard: ToolCallGuard;
  private readonly relay: DeliveryRelay;
  private readonly missions: FileMissionScopeStore;
  private readonly writer = new FileMailboxWriter();
  private readonly waiter = new NoteVerdictWaiter();

  constructor(props: RememberToolProps) {
    const valid = rememberToolPropsSchema.parse(props);

    this.config = valid.config;
    this.log = valid.log;
    this.waitLimitMs = valid.waitLimitMs;
    this.guard = new ToolCallGuard({ log: valid.log });
    this.relay = new DeliveryRelay({
      config: valid.config.hooks,
      environment: valid.config.environment,
      log: valid.log,
      event: 'mcp-relay',
    });
    this.missions = new FileMissionScopeStore({ config: valid.config.hooks });
  }

  async call(
    args: ToolArguments,
    signal: AbortSignal | undefined,
  ): Promise<ToolReply<RememberOutput>> {
    return this.guard.run({
      tool: remember.name,
      work: async () => {
        const parsed = rememberCallSchema.safeParse(args);

        if (!parsed.success) {
          return ToolReplies.refusal({
            tool: remember.name,
            problems: inputProblems.in(args),
          });
        }

        const missing = RememberProblems.missing(parsed.data);

        if (missing.length > 0) {
          return ToolReplies.refusal({
            tool: remember.name,
            problems: missing,
          });
        }

        return this.file({ call: parsed.data, signal });
      },
    });
  }

  private async file(props: {
    call: RememberCall;
    signal: AbortSignal | undefined;
  }): Promise<ToolReply<RememberOutput>> {
    const { call, signal } = props;
    const sessionId = this.config.sessionFor(call.sessionId);

    if (sessionId === undefined) {
      throw new UnknownSessionError();
    }

    const tooLong = RememberProblems.tooLong(call);

    if (tooLong !== undefined) {
      return RememberTool.refused({
        reason: 'note-too-long',
        issues: [tooLong.message],
      });
    }

    const mission = await this.mission(sessionId);
    const scope =
      call.scope ?? (mission && { kind: mission.kind, id: mission.id });

    if (scope === undefined) {
      return RememberTool.refused({
        reason: 'no-mission',
        issues: [
          'This session runs no mission, so the note has no scope. Give scope, the epic or initiative to file it under.',
        ],
      });
    }

    const built = RememberNote.envelope({
      call,
      now: new Date(),
      writer: {
        sessionId,
        harness: mission?.harness ?? 'claude-code',
        scope: { kind: scope.kind, id: scope.id },
        repository:
          mission?.repository ?? WorkspaceProbe.describe(call.cwd)?.repository,
      },
    });

    if ('problems' in built) {
      return ToolReplies.refusal({
        tool: remember.name,
        problems: built.problems,
      });
    }

    return this.send({ envelope: built.envelope, sessionId, signal });
  }

  /** Writes the envelope to the outbox, then reports what became of it. */
  private async send(props: {
    envelope: RememberEnvelope;
    sessionId: string;
    signal: AbortSignal | undefined;
  }): Promise<ToolReply<RememberOutput>> {
    const { envelope, sessionId, signal } = props;
    const mailbox = new SessionMailbox({
      root: this.config.hooks.mailboxRoot,
      sessionId,
    });
    const outboxFile = await this.writer.publish({ mailbox, envelope });

    try {
      const verdict = await this.verdict({
        mailbox,
        noteId: envelope.id,
        outboxFile,
        signal,
      });

      return RememberTool.reply({ noteId: envelope.id, verdict });
    } catch (cause) {
      this.log.failure({ event: remember.name, cause, now: new Date() });

      return RememberTool.reply({
        noteId: envelope.id,
        verdict: { status: 'queued' },
      });
    }
  }

  private async verdict(props: {
    mailbox: SessionMailbox;
    noteId: string;
    outboxFile: string;
    signal: AbortSignal | undefined;
  }): Promise<NoteVerdict> {
    if ((await this.relay.start()) !== undefined) {
      return { status: 'queued' };
    }

    return this.waiter.wait({ ...props, timeoutMs: this.waitLimitMs });
  }

  /** The session's mission record, or `undefined` when there is none. One that cannot be read is logged and counts as none. */
  private async mission(
    sessionId: string,
  ): Promise<MissionScopeRecord | undefined> {
    const found = await this.missions.lookup(sessionId);

    if (found.outcome === 'unreadable') {
      this.log.failure({
        event: remember.name,
        cause: found.cause,
        now: new Date(),
      });
    }

    return found.outcome === 'found' ? found.scope : undefined;
  }

  private static refused(props: {
    reason: string;
    issues: string[];
  }): ToolReply<RememberOutput> {
    const output: RememberOutput = {
      status: 'refused',
      noteId: OrderedEnvelopeId.at(Date.now()),
      ...props,
    };

    return ToolReplies.ok({
      text: `The note was not saved, and nothing was written: ${props.reason}. ${props.issues.join(' ')}\n${JSON.stringify(output)}`,
      output,
    });
  }

  private static reply(props: {
    noteId: string;
    verdict: NoteVerdict;
  }): ToolReply<RememberOutput> {
    const { noteId, verdict } = props;

    if (verdict.status === 'refused') {
      const output: RememberOutput = { ...verdict, noteId };

      return ToolReplies.ok({
        text: `Dash refused the note: ${verdict.reason}. ${verdict.issues.join(' ')}\n${JSON.stringify(output)}`,
        output,
      });
    }

    const output: RememberOutput = { status: verdict.status, noteId };

    return ToolReplies.ok({
      text:
        verdict.status === 'saved'
          ? `The note is saved as ${noteId}.`
          : `The note ${noteId} is queued: Dash has not taken it yet. It is not saved, and it may still be refused. Do not send it again.`,
      output,
    });
  }
}
