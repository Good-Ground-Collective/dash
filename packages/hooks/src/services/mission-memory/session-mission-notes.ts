import { MissionScopeKey } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import {
  FileMissionMemoryCopyReader,
  type MissionMemoryCopyReader,
} from '#src/services/mission-memory/mission-memory-copy-reader.js';
import type { MissionNotesLookup } from '#src/services/mission-memory/mission-notes-lookup.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { SessionMission } from '#src/services/mission-scope/session-mission.js';
import {
  FlightRulesRunningMissionFinder,
  type RunningMissionFinder,
} from '#src/services/running-mission/running-mission-finder.js';
import { TrackerRepositoryPreference } from '#src/services/running-mission/tracker-repository-preference.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

const fileSessionMissionNotesPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  log: z.custom<HookLog>(),
});

export type FileSessionMissionNotesProps = z.input<
  typeof fileSessionMissionNotesPropsSchema
>;

/** Finds the notes of the mission a session runs. */
export interface SessionMissionNotes {
  /**
   * `cwd` is where the session works, which names the repository when the mission record does
   * not.
   */
  find(props: {
    sessionId: string;
    cwd: string | undefined;
  }): Promise<MissionNotesLookup>;
}

/** A `SessionMissionNotes` that reads the bench daemon's local copy and never calls Dash. */
export class FileSessionMissionNotes implements SessionMissionNotes {
  private readonly finder: RunningMissionFinder;
  private readonly records: SessionMission;
  private readonly copies: MissionMemoryCopyReader;

  constructor(props: FileSessionMissionNotesProps) {
    const { config, log } = fileSessionMissionNotesPropsSchema.parse(props);
    const store = new FileMissionScopeStore({ config });

    this.finder = new FlightRulesRunningMissionFinder({
      config,
      dashRecords: store,
      log,
    });
    this.records = new SessionMission({ store, log });
    this.copies = new FileMissionMemoryCopyReader({ config, log });
  }

  async find(props: {
    sessionId: string;
    cwd: string | undefined;
  }): Promise<MissionNotesLookup> {
    const mission = await this.finder.find(props.sessionId);

    if (mission === undefined) {
      return { status: 'no-mission' };
    }

    const record = await this.records.current({
      sessionId: props.sessionId,
      event: 'mission-memory',
    });
    const recorded =
      record?.kind === mission.scope && record.id === mission.id
        ? record.repository
        : undefined;
    const scope = MissionScopeKey.of({
      kind: mission.scope,
      id: mission.id,
      repository:
        recorded ??
        TrackerRepositoryPreference.preferTracker({
          tracker: mission.trackerRepository,
          origin: WorkspaceProbe.describe(props.cwd)?.repository,
        }),
    });

    if (scope === null) {
      return { status: 'no-mission' };
    }

    const read = await this.copies.read(MissionScopeKey.name(scope));

    if (read.status === 'found') {
      return { status: 'found', copy: read.copy };
    }

    return read.reason === 'no-bench'
      ? { status: 'no-bench' }
      : { status: 'not-fetched-yet', scope };
  }
}
