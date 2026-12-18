import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  type MissionLocalPathRedactor,
  missionLocalPathRedactor,
  MissionScopeKey,
  type MissionStatus,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { MissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';
import type {
  MissionReport,
  MissionReportResult,
} from '#src/missions/contracts/mission-report.ts';
import {
  MissionOwnerNotFoundError,
  MissionScopeMismatchError,
  MissionStatusVersionUnsupportedError,
} from '#src/missions/errors.ts';
import { MissionStatusKeys } from '#src/missions/repositories/mission-statuses/mission-status-keys.ts';
import type { MissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import { MissionUpdates } from '#src/missions/services/mission-updates/mission-updates.ts';

const publishingMissionReportIngestPropsSchema = z.object({
  statuses: z.custom<Pick<MissionStatusRepository, 'upsert' | 'find'>>(),
  marks: z.custom<Pick<MissionNoteMarkRepository, 'recordResume'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

export interface MissionReportIngest {
  /** Keeps the report as the latest snapshot of its scope for the person who owns the key, unless a report emitted at the same time or later is already kept. Throws `AgentMismatchError` for an agent key reporting as another name, `MissionStatusVersionUnsupportedError` for a snapshot that is not version 1, and `MissionScopeMismatchError` when the snapshot was taken over another scope than the report names. */
  ingest(props: {
    caller: AgentCaller;
    reporterName: string;
    report: MissionReport;
  }): Promise<MissionReportResult>;
}

/**
 * Stores mission reports and, once a newer one has committed, announces `mission.updated`
 * to the key's owner. A failed announcement is logged and never fails the report. A report
 * from another session than the kept snapshot's also records a resume for its scope, which
 * marks the notes received since as new; a failure to record it is logged the same way.
 *
 * Every local path in the free text of a report is replaced before it is stored: reason
 * details, repository warnings, warnings, settle reasons and cross-epic justifications.
 * A relay that predates the redaction may still send them. `MissionStatusRows` redacts
 * again on read, so a row stored before this change reads back clean too.
 */
export class PublishingMissionReportIngest implements MissionReportIngest {
  private readonly statuses: Pick<MissionStatusRepository, 'upsert' | 'find'>;
  private readonly marks: Pick<MissionNoteMarkRepository, 'recordResume'>;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly updates: MissionUpdates;
  private readonly pathRedactor: MissionLocalPathRedactor =
    missionLocalPathRedactor;

  constructor(props: z.input<typeof publishingMissionReportIngestPropsSchema>) {
    const parsed = publishingMissionReportIngestPropsSchema.parse(props);
    this.statuses = parsed.statuses;
    this.marks = parsed.marks;
    this.principals = parsed.principals;
    this.updates = new MissionUpdates({ liveEvents: parsed.liveEvents });
  }

  async ingest(props: {
    caller: AgentCaller;
    reporterName: string;
    report: MissionReport;
  }): Promise<MissionReportResult> {
    AgentReporterGuard.check(props);
    const message = this.supported(props.report);

    const principal = await this.principals.find({
      id: props.caller.principalId,
    });
    if (principal === null) {
      throw new MissionOwnerNotFoundError();
    }

    const kept = await this.statuses.find(
      MissionStatusKeys.of({ ownerUserId: principal.ownerUserId, message }),
    );
    const stored = await this.statuses.upsert({
      ownerUserId: principal.ownerUserId,
      principalId: props.caller.principalId,
      message,
    });
    if (stored.kind === 'unchanged') {
      return { outcome: 'unchanged' };
    }

    const { status } = stored;
    if (kept !== null && kept.sessionId !== status.sessionId) {
      await this.recordResume({ ownerUserId: status.ownerUserId, message });
    }
    this.updates.announce({
      userId: status.ownerUserId,
      repository: status.repository,
      scopeKind: status.scopeKind,
      scopeId: status.scopeId,
      what: 'a committed mission status',
    });
    return { outcome: 'stored' };
  }

  private async recordResume(props: {
    ownerUserId: string;
    message: MissionStatus;
  }): Promise<void> {
    const { payload } = props.message;
    const scope = MissionScopeKey.of({
      kind: payload.scope.kind,
      id: payload.scope.id,
      repository: payload.repository,
    });
    if (scope === null) {
      return;
    }

    try {
      await this.marks.recordResume({
        key: {
          ownerUserId: props.ownerUserId,
          repository: scope.repository,
          scopeKind: scope.kind,
          scopeId: scope.id,
        },
        at: new Date(),
      });
    } catch (error) {
      DBOS.logger.warn(`Could not record a mission resume: ${String(error)}`);
    }
  }

  private supported(report: MissionReport): MissionStatus {
    const { payload } = report;
    if (!PublishingMissionReportIngest.isVersionOne(payload)) {
      throw new MissionStatusVersionUnsupportedError({
        version: payload.status.v,
      });
    }
    const { scope, status } = payload;
    if (scope.kind !== status.scope.kind || scope.id !== status.scope.id) {
      throw new MissionScopeMismatchError({
        reported: `${scope.kind} ${scope.id}`,
        snapshot: `${status.scope.kind} ${status.scope.id}`,
      });
    }
    return {
      ...report,
      payload: {
        ...payload,
        status: this.pathRedactor.redactStatus(status),
      },
    };
  }

  /** The schema reads a payload whose `status.v` is 1 only as a full v1 snapshot. */
  private static isVersionOne(
    payload: MissionReport['payload'],
  ): payload is MissionStatus['payload'] {
    return payload.status.v === 1;
  }
}
