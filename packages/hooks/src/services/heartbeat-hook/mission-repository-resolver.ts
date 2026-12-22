import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MissionCommandAction } from '#src/services/mission-scope/mission-command.js';
import type { MissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import {
  FlightRulesRunningMissionFinder,
  type RunningMissionFinder,
} from '#src/services/running-mission/running-mission-finder.js';
import { TrackerRepositoryPreference } from '#src/services/running-mission/tracker-repository-preference.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

const missionRepositoryResolverPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  dashRecords: z.custom<MissionScopeStore>(),
  log: z.custom<HookLog>(),
});

export type MissionRepositoryResolverProps = z.input<
  typeof missionRepositoryResolverPropsSchema
>;

/**
 * Names the repository a started mission is filed under. The epic may be tracked somewhere other
 * than the clone the mission builds in, so the tracker repository in the session's flight-rules
 * marker wins, in the origin's casing when it names the same repository as the origin; else it is
 * the `origin` remote of the directory the mission started in. The same precedence serves a
 * session that resumes a mission, through `TrackerRepositoryPreference.preferTracker`.
 */
export class MissionRepositoryResolver {
  private readonly finder: RunningMissionFinder;

  constructor(props: MissionRepositoryResolverProps) {
    this.finder = new FlightRulesRunningMissionFinder(
      missionRepositoryResolverPropsSchema.parse(props),
    );
  }

  async of(props: {
    sessionId: string;
    harness: HookHarness;
    action: Extract<MissionCommandAction, { verb: 'start' }>;
  }): Promise<string | undefined> {
    const { sessionId, harness, action } = props;
    const running = await this.finder.find(sessionId);
    const origin = WorkspaceProbe.describe(action.directory)?.repository;
    const matches =
      running?.harness === harness &&
      running.scope === action.kind &&
      running.id === action.id;

    return TrackerRepositoryPreference.preferTracker({
      tracker: matches ? running.trackerRepository : undefined,
      origin,
    });
  }
}
