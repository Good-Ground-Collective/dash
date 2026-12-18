import {
  MissionScopeKey,
  recall,
  type RecallOutput,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { FileMissionMemoryCopy } from '#src/services/mission-memory/mission-memory-copy.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import {
  type RecallCall,
  recallCallSchema,
} from '#src/services/tool-server/recall/recall-call.js';
import { RecallText } from '#src/services/tool-server/recall/recall-text.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';

export const recallToolPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
});

export type RecallToolProps = z.input<typeof recallToolPropsSchema>;

const inputProblems = new ToolInputProblems({ schema: recallCallSchema });

/**
 * `recall`: reads the notes kept for the session's mission from the copy the bench daemon holds
 * on this machine, and never calls Dash. It says why when there is nothing to read: no bench
 * daemon here, no mission in this session, or no copy fetched yet. A copy with no notes is a
 * found answer with an empty list.
 */
export class RecallTool {
  private readonly config: ToolServerConfig;
  private readonly log: HookLog;
  private readonly guard: ToolCallGuard;
  private readonly missions: FileMissionScopeStore;
  private readonly copies: FileMissionMemoryCopy;

  constructor(props: RecallToolProps) {
    const valid = recallToolPropsSchema.parse(props);

    this.config = valid.config;
    this.log = valid.log;
    this.guard = new ToolCallGuard({ log: valid.log });
    this.missions = new FileMissionScopeStore({ config: valid.config.hooks });
    this.copies = new FileMissionMemoryCopy({
      config: valid.config.hooks,
      log: valid.log,
    });
  }

  async call(args: ToolArguments): Promise<ToolReply<RecallOutput>> {
    return this.guard.run({
      tool: recall.name,
      work: async () => {
        const parsed = recallCallSchema.safeParse(args);

        if (!parsed.success) {
          return ToolReplies.refusal({
            tool: recall.name,
            problems: inputProblems.in(args),
          });
        }

        return this.read(parsed.data);
      },
    });
  }

  private async read(call: RecallCall): Promise<ToolReply<RecallOutput>> {
    const sessionId = this.config.sessionFor(call.sessionId);

    if (sessionId === undefined) {
      throw new UnknownSessionError();
    }

    const found = await this.missions.lookup(sessionId);

    if (found.outcome === 'unreadable') {
      this.log.failure({
        event: recall.name,
        cause: found.cause,
        now: new Date(),
      });
    }

    const key =
      found.outcome === 'found' ? MissionScopeKey.of(found.scope) : null;

    if (key === null) {
      return RecallTool.unavailable({
        reason: 'no-mission',
        text: RecallText.noMission(),
      });
    }

    const read = await this.copies.read(MissionScopeKey.name(key));

    if (read.status === 'unavailable') {
      return RecallTool.unavailable({
        reason: read.reason,
        text:
          read.reason === 'no-bench'
            ? RecallText.noBench()
            : RecallText.notFetchedYet(key),
      });
    }

    const { fetchedAt, memory } = read.copy;
    const kept = {
      ...memory,
      notes: memory.notes.filter(
        (note) => call.kind === undefined || note.kind === call.kind,
      ),
    };

    return ToolReplies.ok({
      text: RecallText.found({ memory: kept, fetchedAt, now: new Date() }),
      output: { status: 'found', fetchedAt, memory: kept },
    });
  }

  private static unavailable(props: {
    reason: NonNullable<RecallOutput['reason']>;
    text: string;
  }): ToolReply<RecallOutput> {
    return ToolReplies.ok({
      text: props.text,
      output: { status: 'unavailable', reason: props.reason },
    });
  }
}
