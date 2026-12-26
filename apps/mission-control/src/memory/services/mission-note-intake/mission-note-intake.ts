import {
  MissionNoteText,
  MissionScopeKey,
  missionNoteTextLimit,
  missionObservationsPerTicket,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type {
  MissionNoteMessage,
  MissionNoteStoreResult,
} from '#src/memory/contracts/mission-note.ts';
import { MissionNoteOwnerNotFoundError } from '#src/memory/errors.ts';
import type { MissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import { MissionNoteDrafts } from '#src/memory/services/mission-note-intake/mission-note-drafts.ts';
import type { MissionNoteIntakeResult } from '#src/memory/services/mission-note-intake/mission-note-intake-result.ts';
import { MissionNoteUpdates } from '#src/memory/services/mission-note-updates/mission-note-updates.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

const storedMissionNoteIntakePropsSchema = z.object({
  notes: z.custom<Pick<MissionNoteRepository, 'store'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

export interface MissionNoteIntake {
  /** Files the note for the caller's workspace, under the scope key of the epic or initiative it names, and answers `created`, or `duplicate` when that workspace already stored a note with its id. Answers `invalid` with `note-too-long` for text fields over the limit together, `observation-limit` for an observation past the limit for its scope and ticket (observations with no ticket, or one Dash cannot place, share one limit per scope), `unknown-replaces` when `replaces` names no current note of the same kind and scope, `id-in-use` when another workspace stored the id, and `malformed` when the scope names nothing. Throws `MissionNoteOwnerNotFoundError` when the key belongs to no person. */
  take(props: {
    caller: AgentCaller;
    reporterName: string;
    message: MissionNoteMessage;
  }): Promise<MissionNoteIntakeResult>;
}

/** Keeps the notes agents write in the repository, once they are within the limits, and announces `mission.notes-changed` to the workspace for each one stored. A failed announcement is logged and never fails the note. */
export class StoredMissionNoteIntake implements MissionNoteIntake {
  private readonly notes: Pick<MissionNoteRepository, 'store'>;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly updates: MissionNoteUpdates;

  constructor(props: z.input<typeof storedMissionNoteIntakePropsSchema>) {
    const parsed = storedMissionNoteIntakePropsSchema.parse(props);
    this.notes = parsed.notes;
    this.principals = parsed.principals;
    this.updates = new MissionNoteUpdates({ liveEvents: parsed.liveEvents });
  }

  async take(props: {
    caller: AgentCaller;
    reporterName: string;
    message: MissionNoteMessage;
  }): Promise<MissionNoteIntakeResult> {
    const { message } = props;
    const { payload } = message;

    const scope = MissionScopeKey.of({
      kind: payload.scope.kind,
      id: payload.scope.id,
      repository: payload.repository,
    });
    if (scope === null) {
      return StoredMissionNoteIntake.invalid('malformed', {
        path: 'payload.scope.id',
        message: 'The epic or initiative the note is filed under has no id.',
      });
    }

    if (MissionNoteText.tooLong(payload)) {
      return StoredMissionNoteIntake.invalid('note-too-long', {
        path: 'payload',
        message: `A note's text fields may add up to ${String(missionNoteTextLimit)} characters; this one adds up to ${String(MissionNoteText.length(payload))}. Shorten it.`,
      });
    }

    const principal = await this.principals.find({
      id: props.caller.principalId,
    });
    if (principal === null) {
      throw new MissionNoteOwnerNotFoundError();
    }

    const stored = await this.notes.store(
      MissionNoteDrafts.of({
        workspaceId: props.caller.workspaceId,
        ownerUserId: principal.ownerUserId,
        principalId: props.caller.principalId,
        reporterName: props.reporterName,
        scope,
        message,
      }),
    );
    if (stored.kind === 'created') {
      this.updates.announce({
        workspaceId: props.caller.workspaceId,
        scope,
      });
    }
    return StoredMissionNoteIntake.result(stored, message);
  }

  private static result(
    stored: MissionNoteStoreResult,
    message: MissionNoteMessage,
  ): MissionNoteIntakeResult {
    if (stored.kind === 'created' || stored.kind === 'duplicate') {
      return { outcome: stored.kind, noteId: stored.note.id };
    }
    if (stored.kind === 'id-in-use') {
      return StoredMissionNoteIntake.invalid('id-in-use', {
        path: 'id',
        message: 'Another workspace already stored a note with this id.',
      });
    }
    if (stored.kind === 'observation-limit') {
      return StoredMissionNoteIntake.observationLimit(message);
    }

    const replaces =
      'replaces' in message.payload ? message.payload.replaces : undefined;
    return StoredMissionNoteIntake.invalid('unknown-replaces', {
      path: 'payload.replaces',
      message: `No current ${message.kind.replace('mission.', '')} of this epic or initiative has the id ${replaces ?? ''}. Leave out replaces, or name a note that was not replaced.`,
    });
  }

  private static observationLimit(
    message: MissionNoteMessage,
  ): MissionNoteIntakeResult {
    const limit = String(missionObservationsPerTicket);
    const foldAdvice =
      'Fold what you noticed into an existing note or the handoff.';
    if (TicketRef.of(message.payload.ticket) === null) {
      return StoredMissionNoteIntake.invalid('observation-limit', {
        path: 'payload',
        message: `At most ${limit} observations are kept for an epic or initiative without a ticket, and this one has them. ${foldAdvice}`,
      });
    }
    return StoredMissionNoteIntake.invalid('observation-limit', {
      path: 'payload.ticket',
      message: `At most ${limit} observations are kept for one ticket, and this one has them. ${foldAdvice}`,
    });
  }

  private static invalid(
    reason: Extract<MissionNoteIntakeResult, { outcome: 'invalid' }>['reason'],
    issue: { path: string; message: string },
  ): MissionNoteIntakeResult {
    return { outcome: 'invalid', reason, issues: [issue] };
  }
}
