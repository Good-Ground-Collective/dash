import type { MissionScopeKeyValue } from '@good-ground-collective/agentic-communication-standards';

import type {
  MissionNoteDraft,
  MissionNoteFields,
  MissionNoteMessage,
} from '#src/memory/contracts/mission-note.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

/** Turns a note an agent sent into the draft that is stored. */
export class MissionNoteDrafts {
  /** The draft for `message`, filed for `workspaceId` under `scope`, written by the agent that `principalId` and `reporterName` name. The ticket is kept in the form `TicketRef` matches by, or dropped when it names no ticket Dash can place. */
  static of(props: {
    workspaceId: string;
    ownerUserId: string;
    principalId: string;
    reporterName: string;
    scope: MissionScopeKeyValue;
    message: MissionNoteMessage;
  }): MissionNoteDraft {
    const { message, scope } = props;
    const { payload } = message;
    const content = MissionNoteDrafts.content(message);

    return {
      id: message.id,
      workspaceId: props.workspaceId,
      ownerUserId: props.ownerUserId,
      reportedBy: props.principalId,
      repository: scope.repository,
      scopeKind: scope.kind,
      scopeId: scope.id,
      ticketRef: TicketRef.of(payload.ticket),
      ...content,
      author: {
        kind: 'agent',
        reporterName: props.reporterName,
        harness: payload.harness,
        sessionId: payload.sessionId,
        agentId: payload.agentId ?? null,
        agentType: payload.agentType ?? null,
      },
      writtenAt: new Date(message.emittedAt),
    };
  }

  private static content(
    message: MissionNoteMessage,
  ): Pick<MissionNoteDraft, 'kind' | 'fields' | 'replaces'> {
    if (message.kind === 'mission.decision') {
      const { question, choice, reason } = message.payload;
      const fields: MissionNoteFields = { question, choice };
      if (reason !== undefined) {
        fields['reason'] = reason;
      }
      return {
        kind: 'decision',
        fields,
        replaces: message.payload.replaces ?? null,
      };
    }
    if (message.kind === 'mission.problem') {
      const { whatBroke, tried, fixed, area } = message.payload;
      return {
        kind: 'problem',
        fields: { whatBroke, tried, fixed, area },
        replaces: message.payload.replaces ?? null,
      };
    }
    if (message.kind === 'mission.observation') {
      const { note, usefulWhen } = message.payload;
      return {
        kind: 'observation',
        fields: { note, usefulWhen },
        replaces: null,
      };
    }

    const { whereThingsStand, next } = message.payload;
    return {
      kind: 'handoff',
      fields: { whereThingsStand, next },
      replaces: null,
    };
  }
}
