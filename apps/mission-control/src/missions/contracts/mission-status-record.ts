import type {
  MissionStatus,
  missionScopeKinds,
} from '@good-ground-collective/agentic-communication-standards';

export type MissionScopeKind = (typeof missionScopeKinds)[number];

/** Which kept snapshot to read: the owner's, for one repository and scope. `repository` is an empty string for reports that named none. */
export interface MissionStatusKey {
  ownerUserId: string;
  repository: string;
  scopeKind: MissionScopeKind;
  scopeId: string;
}

/** The latest mission snapshot kept for one owner, repository and scope. `repository` is an empty string when the report named none. */
export interface MissionStatusRecord {
  id: string;
  ownerUserId: string;
  reportedBy: string;
  repository: string;
  scopeKind: MissionScopeKind;
  scopeId: string;
  sessionId: string;
  harness: string;
  message: MissionStatus;
  emittedAt: Date;
  receivedAt: Date;
}

/** What storing a report did: `stored` when it is now the latest, `unchanged` when the kept one was emitted at the same time or later. */
export type MissionStatusUpsertResult =
  { kind: 'stored'; status: MissionStatusRecord } | { kind: 'unchanged' };
