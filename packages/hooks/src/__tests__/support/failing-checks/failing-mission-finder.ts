import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import type { RunningMissionFinder } from '#src/services/running-mission/running-mission-finder.js';
import type { RunningMission } from '#src/services/running-mission/running-mission.js';

/** A mission finder whose lookup cannot be completed. */
export class FailingMissionFinder implements RunningMissionFinder {
  find(sessionId: string): Promise<RunningMission | undefined> {
    return Promise.reject(new CheckFailedError(`no marker for ${sessionId}`));
  }
}
