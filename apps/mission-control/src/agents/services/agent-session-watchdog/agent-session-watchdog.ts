import { z } from 'zod';

import {
  agentLostAfterMinutes,
  agentStaleAfterMinutes,
  agentWaitingLostAfterMinutes,
  agentWaitingStaleAfterMinutes,
} from '#src/agents/definitions/agent-liveness/agent-liveness.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type {
  NeedsYouTriage,
  SessionLostOutcome,
} from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const minuteMilliseconds = 60 * 1000;

const publishingAgentSessionWatchdogPropsSchema = z.object({
  repository: z.custom<Pick<AgentSessionRepository, 'markSilent'>>(),
  liveEvents: z.custom<LiveEvents>(),
  triage:
    z.custom<Pick<NeedsYouTriage, 'sessionLost' | 'announceSessionLost'>>(),
});

export interface AgentSessionWatchdog {
  /** Marks working and waiting sessions and subagents that have gone silent as of `now`, publishes each change, and answers how many changed. */
  sweep(props: { now: Date }): Promise<number>;
}

/** A working agent silent for 10 minutes is `stale`, and for 30 is `lost`. A waiting agent, which sends no heartbeats of its own while background work runs, is `stale` after 30 minutes and `lost` after 2 hours. Publishes `agent.session.updated` for each row it marks. When a session's own row goes `lost`, its open Needs you items resolve, except one that still has an open agent question, and one "stopped responding" item opens when the session's slot is free, in the same transaction as the mark, and events are published once it has committed. A row that fails is rolled back and retried by the next sweep. A committed row whose Needs you events cannot be announced is not retried. Both kinds of failure are thrown together once the rest of the sweep has finished. */
export class PublishingAgentSessionWatchdog implements AgentSessionWatchdog {
  private readonly repository: Pick<AgentSessionRepository, 'markSilent'>;
  private readonly liveEvents: LiveEvents;
  private readonly triage: Pick<
    NeedsYouTriage,
    'sessionLost' | 'announceSessionLost'
  >;

  constructor(
    props: z.input<typeof publishingAgentSessionWatchdogPropsSchema>,
  ) {
    const parsed = publishingAgentSessionWatchdogPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.liveEvents = parsed.liveEvents;
    this.triage = parsed.triage;
  }

  async sweep(props: { now: Date }): Promise<number> {
    const outcomes = new Map<string, SessionLostOutcome>();
    const failures: unknown[] = [];
    const marked = await this.repository.markSilent({
      working: {
        staleBefore: PublishingAgentSessionWatchdog.minutesBefore({
          now: props.now,
          minutes: agentStaleAfterMinutes,
        }),
        lostBefore: PublishingAgentSessionWatchdog.minutesBefore({
          now: props.now,
          minutes: agentLostAfterMinutes,
        }),
      },
      waiting: {
        staleBefore: PublishingAgentSessionWatchdog.minutesBefore({
          now: props.now,
          minutes: agentWaitingStaleAfterMinutes,
        }),
        lostBefore: PublishingAgentSessionWatchdog.minutesBefore({
          now: props.now,
          minutes: agentWaitingLostAfterMinutes,
        }),
      },
      whenMarked: async ({ state, transaction }) => {
        if (state.agentId === null && state.liveness === 'lost') {
          outcomes.set(
            PublishingAgentSessionWatchdog.key(state),
            await this.triage.sessionLost({ state, transaction }),
          );
        }
      },
      whenFailed: (error) => failures.push(error),
    });

    for (const session of marked) {
      this.liveEvents.publish({
        type: 'agent.session.updated',
        audience: { kind: 'workspace', workspaceId: session.workspaceId },
        data: z.json().parse(session),
      });
      const outcome = outcomes.get(PublishingAgentSessionWatchdog.key(session));
      if (outcome !== undefined) {
        try {
          await this.triage.announceSessionLost(outcome);
        } catch (error) {
          failures.push(error);
        }
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(
        failures,
        `${failures.length} silent agent session changes could not be completed`,
      );
    }
    return marked.length;
  }

  private static key(session: AgentSessionState): string {
    return `${session.reportedBy}/${session.sessionId}/${session.agentId ?? ''}`;
  }

  private static minutesBefore(props: { now: Date; minutes: number }): Date {
    return new Date(props.now.getTime() - props.minutes * minuteMilliseconds);
  }
}
