import type { ActivityRepository } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { FakeGuestGithub } from '#src/__tests__/support/fake-guest-github.ts';
import { githubReleaseCount } from '#src/contracts/github-activity-queries.ts';
import { UnreadableDefaultBranch } from '#src/services/github-guest/default-branches/unreadable-default-branch.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import {
  GithubGuestReleases,
  releaseRepositoryCap,
} from '#src/services/github-guest/releases/github-guest-releases.ts';
import {
  AcmeWidgetsMerges,
  since,
} from '#src/services/github-guest/__tests__/support/acme-widgets-merges.ts';
import { GuestGithubPayloads } from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';

const release = GuestGithubPayloads.release;

describe('GithubGuestActivityFeed releases', () => {
  it('reads none when the query has no since', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] }).withReleases([]);

    const activity = await acme.read();

    expect(activity.releases).toEqual([]);
    expect(activity.releaseReads).toEqual([]);
    expect(
      acme.github.calls.filter(({ path }) => path.endsWith('/releases')),
    ).toEqual([]);
  });

  it('shows the releases published since, never drafts, as an installation records them', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] }).withReleases([
      release({
        nodeId: 'RE_new',
        tag: 'v1.4.0',
        createdAt: '2026-12-03T09:00:00Z',
        publishedAt: '2026-12-03T09:30:00Z',
      }),
      release({
        nodeId: 'RE_draft',
        tag: 'v1.5.0',
        createdAt: '2026-12-03T08:00:00Z',
        publishedAt: null,
      }),
      release({
        nodeId: 'RE_old',
        tag: 'v1.3.0',
        createdAt: '2026-11-20T09:00:00Z',
        publishedAt: '2026-11-20T09:30:00Z',
      }),
    ]);

    const activity = await acme.read({ since });

    expect(activity.releases).toEqual([
      {
        provider: 'github',
        externalId: 'RE_new',
        url: 'https://github.com/acme-widgets/storefront/releases/tag/v1.4.0',
        repositoryId: 'R_storefront',
        tagName: 'v1.4.0',
        name: 'Storefront v1.4.0',
        author: 'grace-example',
        authorAvatarUrl: 'https://avatars.githubusercontent.com/grace-example',
        prerelease: false,
        createdAt: '2026-12-03T09:00:00Z',
        publishedAt: '2026-12-03T09:30:00Z',
      },
    ]);
  });
});

describe('GithubGuestActivityFeed release coverage', () => {
  it('says what the read saw, drafts and old releases included, so an unpublished release is told from a deleted one', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] }).withReleases([
      release({
        nodeId: 'RE_new',
        tag: 'v1.4.0',
        createdAt: '2026-12-03T09:00:00Z',
        publishedAt: '2026-12-03T09:30:00Z',
      }),
      release({
        nodeId: 'RE_old',
        tag: 'v0.0.0',
        createdAt: '2026-11-20T09:00:00Z',
        publishedAt: '2026-11-20T09:30:00Z',
      }),
    ]);

    const activity = await acme.read({ since });

    expect(activity.releaseReads).toEqual([
      {
        repositoryId: 'R_storefront',
        exhaustive: true,
        returnedIds: ['RE_new', 'RE_old'],
        oldestCreatedAt: '2026-11-20T09:00:00Z',
      },
    ]);
    expect(activity.releases[0]).toMatchObject({ name: 'Storefront v1.4.0' });
  });

  it('is not exhaustive when the repository has as many releases as the read asked for', async () => {
    const releases = Array.from({ length: githubReleaseCount }, (_, index) =>
      release({
        nodeId: `RE_${String(index)}`,
        tag: `v1.${String(index)}.0`,
        createdAt: `2026-12-03T0${String(index)}:00:00Z`,
        publishedAt: `2026-12-03T0${String(index)}:30:00Z`,
      }),
    );
    const acme = new AcmeWidgetsMerges({ merged: [21] }).withReleases(releases);

    const activity = await acme.read({ since });

    expect(activity.releaseReads[0]).toMatchObject({
      exhaustive: false,
      oldestCreatedAt: '2026-12-03T00:00:00Z',
    });
  });

  it('leaves out of the reads a repository whose releases the token may not read, so what is stored for it is kept', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] }).withRefusedReleases();

    const activity = await acme.read({ since });

    expect(activity.releaseReads).toEqual([]);
    expect(activity.releases).toEqual([]);
    expect(activity.mergedPullRequests).toHaveLength(1);
  });
});

const query = {
  connectionId: '5b0e4d1c-0000-4000-8000-000000000002',
  organization: 'acme-widgets',
  token: 'github_pat_acme_widgets_fake',
  since,
};

class Candidates {
  static repository(name: string, extra = {}): ActivityRepository {
    return {
      provider: 'github',
      externalId: `R_${name}`,
      url: `https://github.com/acme-widgets/${name}`,
      fullName: `acme-widgets/${name}`,
      defaultBranch: 'main',
      archived: false,
      ...extra,
    };
  }

  static releasesOf(names: string[]) {
    const github = new FakeGuestGithub();
    for (const name of names) {
      github.on({
        method: 'GET',
        path: `/repos/acme-widgets/${name}/releases`,
        reply: { body: [] },
      });
    }
    return {
      github,
      reader: new GithubGuestReleases({
        reads: new EtagGithubConditionalReads({ transport: github.transport }),
      }),
    };
  }
}

describe('GithubGuestReleases which repositories are read', () => {
  it('reads at most the cap, and says so when more were candidates', async () => {
    const names = Array.from(
      { length: releaseRepositoryCap + 1 },
      (_, index) => `app-${String(index)}`,
    );
    const { github, reader } = Candidates.releasesOf(names);

    const read = await reader.read({
      query,
      repositories: names.map((name) => Candidates.repository(name)),
    });

    expect(github.calls).toHaveLength(releaseRepositoryCap);
    expect(read.releaseReads).toHaveLength(releaseRepositoryCap);
    expect(read.truncated).toBe(true);
  });

  it('reads each repository once, and never an archived one or a name GitHub would not show', async () => {
    const { github, reader } = Candidates.releasesOf(['app', 'old', 'hidden']);

    const read = await reader.read({
      query,
      repositories: [
        Candidates.repository('app'),
        Candidates.repository('app'),
        Candidates.repository('old', { archived: true }),
        UnreadableDefaultBranch.repository({
          fullName: 'acme-widgets/hidden',
          refusal: 'refused',
        }),
      ],
    });

    expect(github.calls.map(({ path }) => path)).toEqual([
      '/repos/acme-widgets/app/releases',
    ]);
    expect(read.truncated).toBe(false);
  });
});
