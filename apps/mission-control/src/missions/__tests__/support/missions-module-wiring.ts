import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { FailingLiveEvents } from '#src/live/__tests__/support/failing-live-events.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { MarkedMissionResumes } from '#src/memory/services/mission-resumes/mission-resumes.ts';
import type { InMemoryMissionStatuses } from '#src/missions/__tests__/support/in-memory-mission-statuses.ts';
import type { InMemoryMissionStops } from '#src/missions/__tests__/support/in-memory-mission-stops.ts';
import type { MissionChats } from '#src/missions/contracts/mission-chat.ts';
import type { MissionTaskStops } from '#src/missions/contracts/mission-stop.ts';
import { MissionsModule } from '#src/missions/module.ts';
import type { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';

/** What a test may change of the module. */
export interface MissionsWiringOptions {
  failingLiveEvents?: boolean;
  missionTasks?: MissionTaskStops;
  missionChats?: MissionChats;
}

/**
 * The missions module over in-memory records. Unless given, no objective has a mission task or a
 * mission chat. With `failingLiveEvents`, every publish throws.
 */
export class MissionsModuleWiring {
  static over(
    props: MissionsWiringOptions & {
      accounts: ServiceAccountHarness;
      statuses: InMemoryMissionStatuses;
      marks: InMemoryMissionNoteMarks;
      stops: InMemoryMissionStops;
      records: InMemoryObjectiveRecords;
      liveEvents: LiveEvents;
    },
  ): MissionsModule {
    const { accounts, statuses, marks, stops, records, liveEvents } = props;
    return new MissionsModule({
      authentication: accounts.auth.agentAuthentication,
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      statuses,
      resumes: new MarkedMissionResumes({ marks }),
      stops,
      objectives: records,
      principals: accounts.repository,
      liveEvents:
        props.failingLiveEvents === true ? new FailingLiveEvents() : liveEvents,
      missionTasks: props.missionTasks ?? {
        stopForObjective: async () => null,
        stopInWorkspace: async () => null,
      },
      missionChats: props.missionChats ?? { forObjective: async () => null },
    });
  }
}
