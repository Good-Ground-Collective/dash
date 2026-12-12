import { z } from 'zod';

import {
  benchHarnessReleases,
  type HarnessPublication,
} from '#src/benches/definitions/bench-harness-releases/bench-harness-releases.ts';
import type { HarnessReleaseLookup } from '#src/benches/services/harness-latest-versions/harness-release-lookup.ts';
import { PublishedHarnessReleaseLookup } from '#src/benches/services/harness-latest-versions/published-harness-release-lookup.ts';

const cachedHarnessLatestVersionsPropsSchema = z.object({
  lookup: z
    .custom<HarnessReleaseLookup>()
    .default(() => new PublishedHarnessReleaseLookup()),
  releases: z
    .custom<ReadonlyMap<string, HarnessPublication>>()
    .default(() => benchHarnessReleases)
    .describe(
      'What to look up, by id, and where each is published. Defaults to the harnesses Dash can update.',
    ),
  freshMilliseconds: z.number().default(60 * 60 * 1000),
  unansweredMilliseconds: z.number().default(60 * 1000),
});

export interface HarnessLatestVersions {
  /** The latest release of each one tracked, by id. One whose publisher did not answer is left out. */
  latest(): Promise<Record<string, string>>;
}

interface CachedRelease {
  version: string | null;
  expiresAt: number;
}

/** Looks up the latest version of each release it tracks the first time it is wanted and keeps the answer for an hour, so showing the benches page costs the publishers nothing most of the time. A publisher that did not answer is asked again after a minute. */
export class CachedHarnessLatestVersions implements HarnessLatestVersions {
  private readonly lookup: HarnessReleaseLookup;
  private readonly releases: ReadonlyMap<string, HarnessPublication>;
  private readonly freshMilliseconds: number;
  private readonly unansweredMilliseconds: number;
  private readonly cache = new Map<string, CachedRelease>();

  constructor(props?: z.input<typeof cachedHarnessLatestVersionsPropsSchema>) {
    const parsed = cachedHarnessLatestVersionsPropsSchema.parse(props ?? {});
    this.lookup = parsed.lookup;
    this.releases = parsed.releases;
    this.freshMilliseconds = parsed.freshMilliseconds;
    this.unansweredMilliseconds = parsed.unansweredMilliseconds;
  }

  async latest(): Promise<Record<string, string>> {
    const entries = await Promise.all(
      [...this.releases.keys()].map(
        async (harnessId) =>
          [harnessId, await this.release(harnessId)] as const,
      ),
    );
    return Object.fromEntries(
      entries.flatMap(([harnessId, version]) =>
        version === null ? [] : [[harnessId, version]],
      ),
    );
  }

  private async release(harnessId: string): Promise<string | null> {
    const cached = this.cache.get(harnessId);
    if (cached !== undefined && cached.expiresAt > Date.now()) {
      return cached.version;
    }

    const publication = this.releases.get(harnessId);
    const version =
      publication === undefined ? null : await this.lookup.latest(publication);
    this.cache.set(harnessId, {
      version,
      expiresAt:
        Date.now() +
        (version === null
          ? this.unansweredMilliseconds
          : this.freshMilliseconds),
    });
    return version;
  }
}
