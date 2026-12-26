import type { AgentStop } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { MissionStopAckResult } from '#src/missions/contracts/mission-stop.ts';
import type { MissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import type { MissionUpdates } from '#src/missions/services/mission-updates/mission-updates.ts';

const principalMissionStopHandoffPropsSchema = z.object({
  stops:
    z.custom<Pick<MissionStopRepository, 'claimPending' | 'markDelivered'>>(),
  updates: z.custom<MissionUpdates>(),
});

export interface MissionStopHandoff {
  /** The stops people asked for over sessions this caller's key reported missions for, oldest first and at most 100. Nothing is marked, so a stop that is not acknowledged comes back on the next fetch. Throws `AgentMismatchError` for an agent key fetching as another name. */
  fetch(props: {
    caller: AgentCaller;
    reporterName: string;
  }): Promise<AgentStop[]>;
  /** Marks the caller's pending stops among `stopIds` as delivered, lists the rest as ignored, and announces `mission.updated` for each delivered stop to the key's workspace. */
  acknowledge(props: {
    caller: AgentCaller;
    reporterName: string;
    stopIds: string[];
  }): Promise<MissionStopAckResult>;
}

/** Hands a forwarder only the stops addressed to its own key, whatever name it reports as, so another person's key never sees them. */
export class PrincipalMissionStopHandoff implements MissionStopHandoff {
  private readonly stops: Pick<
    MissionStopRepository,
    'claimPending' | 'markDelivered'
  >;
  private readonly updates: MissionUpdates;

  constructor(props: z.input<typeof principalMissionStopHandoffPropsSchema>) {
    const parsed = principalMissionStopHandoffPropsSchema.parse(props);
    this.stops = parsed.stops;
    this.updates = parsed.updates;
  }

  async fetch(props: {
    caller: AgentCaller;
    reporterName: string;
  }): Promise<AgentStop[]> {
    AgentReporterGuard.check(props);

    const pending = await this.stops.claimPending(props.caller.principalId);
    return pending.map(({ message }) => message);
  }

  async acknowledge(props: {
    caller: AgentCaller;
    reporterName: string;
    stopIds: string[];
  }): Promise<MissionStopAckResult> {
    AgentReporterGuard.check(props);

    const result = await this.stops.markDelivered(
      props.caller.principalId,
      props.stopIds,
    );
    for (const stop of result.delivered) {
      this.updates.announce({
        workspaceId: props.caller.workspaceId,
        repository: stop.repository,
        scopeKind: stop.scopeKind,
        scopeId: stop.scopeId,
        what: 'a delivered mission stop',
      });
    }
    return {
      delivered: result.delivered.map(({ id }) => id),
      ignoredIds: result.ignoredIds,
    };
  }
}
