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

const githubReleaseListSchema = z.array(
  z
    .object({
      tag_name: z.string(),
      draft: z.boolean(),
      prerelease: z.boolean(),
    })
    .transform(({ tag_name: tagName, draft, prerelease }) => ({
      tagName,
      draft,
      prerelease,
    })),
);
const publishedFileSchema = z.object({ version: z.string() });

const publishedHarnessReleaseLookupPropsSchema = z.object({
  timeoutMilliseconds: z
    .number()
    .int()
    .positive()
    .default(lookupTimeoutMilliseconds)
    .describe(
      'How long one lookup may take in total, a multi-page tag-prefix lookup included.',
    ),
});

/** How many pages of a repository's releases are read looking for a tag prefix, newest first. */
const maxReleasePages = 5;
const nextPagePattern = /<(?<url>[^>]+)>\s*;\s*rel="next"/u;

/** Asks the npm registry for a package's `latest` version, GitHub for a repository's latest release, its newest release under a tag prefix, or a version file on its default branch, with no credentials. */
export class PublishedHarnessReleaseLookup implements HarnessReleaseLookup {
  private readonly timeoutMilliseconds: number;

  constructor(
    props?: z.input<typeof publishedHarnessReleaseLookupPropsSchema>,
  ) {
    const parsed = publishedHarnessReleaseLookupPropsSchema.parse(props ?? {});
    this.timeoutMilliseconds = parsed.timeoutMilliseconds;
  }

  async latest(publication: HarnessPublication): Promise<string | null> {
    try {
      const version = await this.published(publication);
      return version === null ? null : HarnessVersions.versionIn(version);
    } catch {
      return null;
    }
  }

  private async published(
    publication: HarnessPublication,
  ): Promise<string | null> {
    if (publication.kind === 'npm') {
      return this.npmLatest(publication.packageName);
    }
    if (publication.kind === 'github') {
      return this.githubLatest(publication.repository);
    }
    if (publication.kind === 'github-tagged') {
      return this.newestTagged(publication);
    }
    return this.fileVersion(publication);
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

  /** The highest version among the published releases whose tag starts with the prefix. Drafts and pre-releases are skipped, as the daemon's own update skips them. */
  private async newestTagged(props: {
    repository: string;
    tagPrefix: string;
  }): Promise<string | null> {
    let url: string | null =
      `https://api.github.com/repos/${props.repository}/releases?per_page=100`;
    const deadline = AbortSignal.timeout(this.timeoutMilliseconds);
    for (let page = 0; page < maxReleasePages && url !== null; page += 1) {
      const response = await this.fetchJson({ url, signal: deadline });
      const releases = githubReleaseListSchema.safeParse(
        response === null ? null : await response.json(),
      );
      if (response === null || !releases.success) {
        return null;
      }

      const newest = this.highestVersion(
        releases.data
          .filter(
            (release) =>
              !release.draft &&
              !release.prerelease &&
              release.tagName.startsWith(props.tagPrefix),
          )
          .map((release) =>
            HarnessVersions.versionIn(
              release.tagName.slice(props.tagPrefix.length),
            ),
          ),
      );
      if (newest !== null) {
        return newest;
      }
      url =
        nextPagePattern.exec(response.headers.get('link') ?? '')?.groups?.[
          'url'
        ] ?? null;
    }
    return null;
  }

  private highestVersion(versions: (string | null)[]): string | null {
    let highest: string | null = null;
    for (const version of versions) {
      if (
        version !== null &&
        (highest === null ||
          HarnessVersions.isBehind({ installed: highest, latest: version }) ===
            true)
      ) {
        highest = version;
      }
    }
    return highest;
  }

  private async fileVersion(props: {
    repository: string;
    path: string;
  }): Promise<string | null> {
    const answer = await this.read({
      url: `https://raw.githubusercontent.com/${props.repository}/HEAD/${props.path}`,
      schema: publishedFileSchema,
    });
    return answer?.version ?? null;
  }

  private async read<Answer>(props: {
    url: string;
    schema: z.ZodType<Answer>;
  }): Promise<Answer | null> {
    const response = await this.fetchJson({ url: props.url });
    if (response === null) {
      return null;
    }

    const parsed = props.schema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  }

  /** Without a `signal`, the request gets its own budget; a multi-page lookup passes one signal so all its pages share a single budget. */
  private async fetchJson(props: {
    url: string;
    signal?: AbortSignal;
  }): Promise<Response | null> {
    const response = await fetch(props.url, {
      headers: {
        accept: 'application/json',
        'user-agent': 'dash-mission-control',
      },
      signal: props.signal ?? AbortSignal.timeout(this.timeoutMilliseconds),
    });
    return response.ok ? response : null;
  }
}
