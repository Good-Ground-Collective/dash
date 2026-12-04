import type { GuestActivityQuery } from '@dash/integrations-core';

import {
  FakeGuestGithub,
  type GuestJson,
} from '#src/__tests__/support/fake-guest-github.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestActivityFeed } from '#src/services/github-guest/github-guest-activity-feed.ts';
import {
  connectionId,
  apiRepo,
} from '#src/services/github-guest/__tests__/support/acme-widgets-github.ts';
import { GuestGithubPayloads } from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';

export const since = '2026-12-02T12:00:00.000Z';

/** What `acme-widgets` shows ada-example of her merges and of the releases of the repository they are in. */
export class AcmeWidgetsMerges {
  readonly github = new FakeGuestGithub();
  readonly feed = new GithubGuestActivityFeed({
    reads: new EtagGithubConditionalReads({ transport: this.github.transport }),
  });

  constructor(props: { merged: number[]; mergedTotal?: number }) {
    this.github
      .on({
        method: 'GET',
        path: '/user',
        reply: { body: { login: 'ada-example' }, headers: { etag: '"user"' } },
      })
      .on({
        method: 'GET',
        path: '/search/issues',
        reply: (call) => {
          const q = call.query.get('q') ?? '';
          const items = q.includes('is:merged')
            ? props.merged.map((number) =>
                GuestGithubPayloads.searchItem({
                  nodeId: `PR_merged_${String(number)}`,
                  number,
                  kind: 'pull',
                  author: 'ada-example',
                }),
              )
            : [];
          return {
            body: {
              total_count: q.includes('is:merged')
                ? (props.mergedTotal ?? items.length)
                : 0,
              items,
            },
            headers: { etag: `"${q}"` },
          };
        },
      })
      .on({
        method: 'GET',
        path: apiRepo,
        reply: { body: GuestGithubPayloads.repository() },
      });
    for (const number of props.merged) {
      this.github.on({
        method: 'GET',
        path: `${apiRepo}/pulls/${String(number)}`,
        reply: {
          body: GuestGithubPayloads.pull({
            nodeId: `PR_merged_${String(number)}`,
            number,
            author: 'ada-example',
            mergedAt: '2026-12-03T08:00:00Z',
          }),
          headers: { etag: `"pull-${String(number)}"` },
        },
      });
    }
  }

  withReleases(releases: GuestJson): this {
    this.github.on({
      method: 'GET',
      path: `${apiRepo}/releases`,
      reply: { body: releases, headers: { etag: '"releases"' } },
    });
    return this;
  }

  withRefusedReleases(): this {
    this.github.on({
      method: 'GET',
      path: `${apiRepo}/releases`,
      reply: { status: 403, body: { message: 'Resource not accessible' } },
    });
    return this;
  }

  read(props: { since?: string } = {}) {
    const query: GuestActivityQuery = {
      connectionId,
      organization: 'acme-widgets',
      token: 'github_pat_acme_widgets_fake',
    };
    if (props.since !== undefined) {
      query.since = props.since;
    }
    return this.feed.read(query);
  }
}
