import type { RunningMission } from '#src/services/running-mission/running-mission.js';
import type { RunningMissionFinder } from '#src/services/running-mission/running-mission-finder.js';
import type { ToolServerRegistry } from '#src/services/tool-server-registry/tool-server-registry.js';

/** What the failing checks fail with, so a test can tell it from a fault of its own. */
export class CheckFailedError extends Error {
  override name = 'CheckFailedError';
}

/** A tool server registry whose question "is it running?" cannot be answered. */
export class FailingToolServerRegistry implements ToolServerRegistry {
  isRunning(claudePid: number | undefined): boolean {
    const failure = new CheckFailedError(`no record for ${claudePid}`);
    throw failure;
  }

  register(): void {
    return;
  }

  unregister(): void {
    return;
  }
}

/** A mission finder whose lookup cannot be completed. */
export class FailingMissionFinder implements RunningMissionFinder {
  find(sessionId: string): Promise<RunningMission | undefined> {
    return Promise.reject(new CheckFailedError(`no marker for ${sessionId}`));
  }
}

/** Functions that fail when a test swaps them in for a check. */
export class FailingChecks {
  static throwing(label: string): () => never {
    return () => {
      const failure = new CheckFailedError(label);
      throw failure;
    };
  }
}
