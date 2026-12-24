import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { FailingLiveEvents } from '#src/live/__tests__/support/failing-live-events.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { MarkedMissionResumes } from '#src/memory/services/mission-resumes/mission-resumes.ts';
import type { InMemoryMissionStatuses } from '#src/missions/__tests__/support/in-memory-mission-statuses.ts';
import type { InMemoryMissionStops } from '#src/missions/__tests__/support/in-memory-mission-stops.ts';
import type { MissionTaskStops } from '#src/missions/contracts/mission-stop.ts';
import { MissionsModule } from '#src/missions/module.ts';
import type { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';

/**
 * The missions module over in-memory records. Unless given, no objective has a mission task. With
 * `failingLiveEvents`, every publish throws.
 */
export class MissionsModuleWiring {
  static over(props: {
    accounts: ServiceAccountHarness;
    statuses: InMemoryMissionStatuses;
    marks: InMemoryMissionNoteMarks;
    stops: InMemoryMissionStops;
    records: InMemoryObjectiveRecords;
    liveEvents: LiveEvents;
    failingLiveEvents: boolean | undefined;
    missionTasks: MissionTaskStops | undefined;
  }): MissionsModule {
    const { accounts, statuses, marks, stops, records, liveEvents } = props;
    return new MissionsModule({
      authentication: accounts.auth.agentAuthentication,
      identity: accounts.auth.identity,
      statuses,
      resumes: new MarkedMissionResumes({ marks }),
      stops,
      objectives: records,
      principals: accounts.repository,
      liveEvents:
        props.failingLiveEvents === true ? new FailingLiveEvents() : liveEvents,
      missionTasks: props.missionTasks ?? {
        stopForObjective: async () => null,
      },
    });
  }
}
