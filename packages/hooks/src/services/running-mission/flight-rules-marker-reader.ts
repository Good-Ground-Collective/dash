import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  flightRulesMarkerSchema,
  githubTrackerRepositorySchema,
} from '#src/services/running-mission/flight-rules-marker.js';
import { type MarkerLookup } from '#src/services/running-mission/marker-lookup.js';
import { runningMissionSchema } from '#src/services/running-mission/running-mission.js';

/**
 * Reads the per-session marker files flight-rules documents in `docs/mission-stop-hook.md`. It never writes.
 * A marker whose scope isn't one Dash knows is treated as damaged: no mission, logged as a failure.
 */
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

    const parsed = flightRulesMarkerSchema.safeParse(text);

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

    const trackerRepository = githubTrackerRepositorySchema.safeParse(
      marker.trackerIdentity,
    );

    return {
      outcome: 'found',
      mission: runningMissionSchema.parse({
        ...marker,
        ...(trackerRepository.success && {
          trackerRepository: trackerRepository.data,
        }),
      }),
    };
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
