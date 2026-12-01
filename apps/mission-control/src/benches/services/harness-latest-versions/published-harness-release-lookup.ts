import { z } from 'zod';

import type { HarnessPublication } from '#src/benches/definitions/bench-harness-releases/bench-harness-releases.ts';
import { HarnessVersions } from '#src/benches/definitions/harness-versions/harness-versions.ts';
import type { HarnessReleaseLookup } from '#src/benches/services/harness-latest-versions/harness-release-lookup.ts';

/** Kept well under the web client's 5000 ms budget, so a slow publisher leaves the matrix time to answer with the version unknown. */
export const lookupTimeoutMilliseconds = 2000;

const npmLatestSchema = z.object({ version: z.string() });
const githubLatestReleaseSchema = z
  .object({ tag_name: z.string() })
  .transform(({ tag_name: tagName }) => ({ tagName }));

/** Asks the npm registry for a package's `latest` version and GitHub for a repository's latest release, with no credentials. */
export class PublishedHarnessReleaseLookup implements HarnessReleaseLookup {
  async latest(publication: HarnessPublication): Promise<string | null> {
    try {
      const version =
        publication.kind === 'npm'
          ? await this.npmLatest(publication.packageName)
          : await this.githubLatest(publication.repository);
      return version === null ? null : HarnessVersions.versionIn(version);
    } catch {
      return null;
    }
  }

  private async npmLatest(packageName: string): Promise<string | null> {
    const answer = await this.read({
      url: `https://registry.npmjs.org/${packageName}/latest`,
      schema: npmLatestSchema,
    });
    return answer?.version ?? null;
  }

  private async githubLatest(repository: string): Promise<string | null> {
    const answer = await this.read({
      url: `https://api.github.com/repos/${repository}/releases/latest`,
      schema: githubLatestReleaseSchema,
    });
    return answer?.tagName ?? null;
  }

  private async read<Answer>(props: {
    url: string;
    schema: z.ZodType<Answer>;
  }): Promise<Answer | null> {
    const response = await fetch(props.url, {
      headers: {
        accept: 'application/json',
        'user-agent': 'dash-mission-control',
      },
      signal: AbortSignal.timeout(lookupTimeoutMilliseconds),
    });
    if (!response.ok) {
      return null;
    }

    const parsed = props.schema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  }
}
