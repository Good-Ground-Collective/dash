import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { hookHarnessSchema } from '#src/contracts/hook-harness.js';
import { type HookLog } from '#src/services/hook-log/hook-log.js';
import { type MissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { FlightRulesMarkerReader } from '#src/services/running-mission/flight-rules-marker-reader.js';
import { type RunningMission } from '#src/services/running-mission/running-mission.js';

const runningMissionFinderPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  dashRecords: z.custom<MissionScopeStore>(),
  log: z.custom<HookLog>(),
});

export type RunningMissionFinderProps = z.input<
  typeof runningMissionFinderPropsSchema
>;

/** Tells which mission, if any, a session is running. */
export interface RunningMissionFinder {
  /**
   * Reads fresh on every call: flight-rules writes the marker a moment after the command that starts
   * the mission. A session with no record has no mission and logs nothing, since most sessions never
   * run one. A damaged or unreadable record, or a folder that can't be inspected, also means no
   * mission and logs one failure.
   */
  find(sessionId: string): Promise<RunningMission | undefined>;
}

const harnesses = hookHarnessSchema.options;

/**
 * A `RunningMissionFinder` that trusts flight-rules' own marker whenever its folder exists, so a
 * resumed or compacted session is still found and a completed mission is not. The older marker
 * folder stays supported because flight-rules before 3.41.0 writes only there. Dash's record answers
 * only where flight-rules keeps no markers. It writes nothing. A subagent's hook payload carries its
 * parent's session ID, so looking up by session ID finds the parent's mission.
 */
export class FlightRulesRunningMissionFinder implements RunningMissionFinder {
  private readonly props: z.output<typeof runningMissionFinderPropsSchema>;
  private readonly reader = new FlightRulesMarkerReader();

  constructor(props: RunningMissionFinderProps) {
    this.props = runningMissionFinderPropsSchema.parse(props);
  }

  async find(sessionId: string): Promise<RunningMission | undefined> {
    const folders = await this.existingFolders();

    if (folders === undefined) {
      return undefined;
    }

    if (folders.length === 0) {
      return this.findInDashRecord(sessionId);
    }

    for (const directory of folders) {
      for (const harness of harnesses) {
        const lookup = await this.reader.read({
          directory,
          harness,
          sessionId,
        });

        if (lookup.outcome === 'found') {
          return lookup.mission;
        }

        if (lookup.outcome === 'unreadable') {
          this.report(lookup.cause);

          return undefined;
        }
      }
    }

    return undefined;
  }

  /** The marker folders that exist, newest location first; undefined when one can't be inspected. */
  private async existingFolders(): Promise<string[] | undefined> {
    const { config } = this.props;
    const candidates = [
      config.flightRulesMarkersDirectory,
      config.flightRulesLegacyMarkersDirectory,
    ].filter((directory) => directory !== undefined);
    const existing: string[] = [];

    for (const directory of candidates) {
      const folder = await this.reader.folderExists(directory);

      if ('cause' in folder) {
        this.report(folder.cause);

        return undefined;
      }

      if (folder.exists) {
        existing.push(directory);
      }
    }

    return existing;
  }

  private async findInDashRecord(
    sessionId: string,
  ): Promise<RunningMission | undefined> {
    const lookup = await this.props.dashRecords.lookup(sessionId);

    if (lookup.outcome === 'absent') {
      return undefined;
    }

    if (lookup.outcome === 'unreadable') {
      this.report(lookup.cause);

      return undefined;
    }

    const record = lookup.scope;

    return {
      sessionId: record.sessionId,
      harness: record.harness,
      scope: record.kind,
      id: record.id,
      startedAt: record.startedAt,
    };
  }

  private report(cause: unknown): void {
    this.props.log.failure({
      event: 'running-mission',
      cause,
      now: new Date(),
    });
  }
}
