import type { MissionStatus } from '@good-ground-collective/agentic-communication-standards';

import type { MissionStatusKey } from '#src/missions/contracts/mission-status-record.ts';

/** The key a report is kept under. */
export class MissionStatusKeys {
  /** The workspace's key for the report's repository and scope; a missing repository is an empty string, so the unique index holds for it. */
  static of(props: {
    workspaceId: string;
    message: MissionStatus;
  }): MissionStatusKey {
    const { payload } = props.message;
    return {
      workspaceId: props.workspaceId,
      repository: payload.repository ?? '',
      scopeKind: payload.scope.kind,
      scopeId: payload.scope.id,
    };
  }
}
