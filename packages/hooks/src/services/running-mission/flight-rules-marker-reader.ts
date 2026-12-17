import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { hookHarnessSchema } from '#src/contracts/hook-harness.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { missionKindSchema } from '#src/services/mission-scope/mission-scope-record.js';
import {
  type RunningMission,
  runningMissionSchema,
} from '#src/services/running-mission/running-mission.js';

const markerSchema = jsonLineSchema.pipe(
  z.object({
    v: z.literal(1),
    harness: hookHarnessSchema,
    sessionId: z.string().min(1),
    scope: missionKindSchema,
    id: z.string().min(1),
    startedAt: z.string().min(1),
  }),
);

/** What looking for one session's marker in one folder found. */
export type MarkerLookup =
  | { outcome: 'absent' }
  | { outcome: 'found'; mission: RunningMission }
  | { outcome: 'unreadable'; cause: unknown };

/** Reads the per-session marker files flight-rules documents in `docs/mission-stop-hook.md`. It never writes. */
export class FlightRulesMarkerReader {
  /** Whether the folder exists; a folder that can't be inspected counts as unreadable, not as missing. */
  async folderExists(
    directory: string,
  ): Promise<{ exists: boolean } | { cause: unknown }> {
    try {
      return { exists: (await stat(directory)).isDirectory() };
    } catch (cause) {
      return FlightRulesMarkerReader.isMissing(cause)
        ? { exists: false }
        : { cause };
    }
  }

  async read(props: {
    directory: string;
    harness: string;
    sessionId: string;
  }): Promise<MarkerLookup> {
    const file = path.join(
      props.directory,
      FlightRulesMarkerReader.fileName(props),
    );
    let text: string;

    try {
      text = await readFile(file, 'utf8');
    } catch (cause) {
      return FlightRulesMarkerReader.isMissing(cause)
        ? { outcome: 'absent' }
        : { outcome: 'unreadable', cause };
    }

    const parsed = markerSchema.safeParse(text);

    if (!parsed.success) {
      return { outcome: 'unreadable', cause: parsed.error };
    }

    const marker = parsed.data;

    if (
      marker.sessionId !== props.sessionId ||
      marker.harness !== props.harness
    ) {
      return {
        outcome: 'unreadable',
        cause: new Error(`${file} names another session or harness`),
      };
    }

    return { outcome: 'found', mission: runningMissionSchema.parse(marker) };
  }

  /** The file name flight-rules gives a session's marker: every character outside `[A-Za-z0-9._-]` becomes `_`. */
  static fileName(props: { harness: string; sessionId: string }): string {
    return `${props.harness}-${props.sessionId.replaceAll(/[^\w.-]/g, '_')}.json`;
  }

  private static isMissing(cause: unknown): boolean {
    return (
      cause instanceof Error &&
      'code' in cause &&
      (cause.code === 'ENOENT' || cause.code === 'ENOTDIR')
    );
  }
}
