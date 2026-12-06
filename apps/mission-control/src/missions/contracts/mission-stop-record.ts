import type { AgentStop } from '@good-ground-collective/agentic-communication-standards';

import type { MissionScopeKind } from '#src/missions/contracts/mission-status-record.ts';

/** One `agent.stop` a person asked for from a mission, addressed to the key that reported the mission. `repository` is an empty string when the mission named none. */
export interface MissionStopRecord {
  id: string;
  sessionId: string;
  reportedBy: string;
  requestedByUserId: string;
  repository: string;
  scopeKind: MissionScopeKind;
  scopeId: string;
  message: AgentStop;
  requestedAt: Date;
  deliveredAt: Date | null;
  /** When an undelivered stop passed the expiry bound and stopped being offered; `null` while it is pending or once it is delivered. */
  expiredAt: Date | null;
}

/** A stop to store: everything but when it is delivered or expired. */
export type NewMissionStop = Omit<
  MissionStopRecord,
  'deliveredAt' | 'expiredAt'
>;

/** What asking for a stop did: `requested` when the request is new, `pending` when one for the same key and session was already waiting and is answered instead. */
export interface MissionStopRequestResult {
  kind: 'requested' | 'pending';
  stop: MissionStopRecord;
}

/** What acknowledging stops did: the requests now delivered, and the ids that were not the key's pending requests. */
export interface MissionStopDeliveryResult {
  delivered: MissionStopRecord[];
  ignoredIds: string[];
}
