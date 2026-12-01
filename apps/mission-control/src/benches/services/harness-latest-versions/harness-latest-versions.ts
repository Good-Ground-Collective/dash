import { z } from 'zod';

import { benchHarnessReleases } from '#src/benches/definitions/bench-harness-releases/bench-harness-releases.ts';
import type { HarnessReleaseLookup } from '#src/benches/services/harness-latest-versions/harness-release-lookup.ts';
import { PublishedHarnessReleaseLookup } from '#src/benches/services/harness-latest-versions/published-harness-release-lookup.ts';

const cachedHarnessLatestVersionsPropsSchema = z.object({
  lookup: z
    .custom<HarnessReleaseLookup>()
    .default(() => new PublishedHarnessReleaseLookup()),
  freshMilliseconds: z.number().default(60 * 60 * 1000),
  unansweredMilliseconds: z.number().default(60 * 1000),
});

export interface HarnessLatestVersions {
  /** The latest release of each harness Dash tracks, by harness id. A harness whose publisher did not answer is left out. */
  latest(): Promise<Record<string, string>>;
}

interface CachedRelease {
  version: string | null;
  expiresAt: number;
}

/** Looks each harness's latest release up when it is first wanted and keeps the answer for an hour, so showing the benches page costs the publishers nothing most of the time. A publisher that did not answer is asked again after a minute. */
export class CachedHarnessLatestVersions implements HarnessLatestVersions {
  private readonly lookup: HarnessReleaseLookup;
  private readonly freshMilliseconds: number;
  private readonly unansweredMilliseconds: number;
  private readonly cache = new Map<string, CachedRelease>();

  constructor(props?: z.input<typeof cachedHarnessLatestVersionsPropsSchema>) {
    const parsed = cachedHarnessLatestVersionsPropsSchema.parse(props ?? {});
    this.lookup = parsed.lookup;
    this.freshMilliseconds = parsed.freshMilliseconds;
    this.unansweredMilliseconds = parsed.unansweredMilliseconds;
  }

  async latest(): Promise<Record<string, string>> {
    const entries = await Promise.all(
      [...benchHarnessReleases.keys()].map(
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

    const publication = benchHarnessReleases.get(harnessId);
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
