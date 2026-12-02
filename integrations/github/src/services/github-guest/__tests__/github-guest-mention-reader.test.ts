import { describe, expect, it } from 'vitest';

import {
  FakeGuestGithub,
  type GuestJson,
} from '#src/__tests__/support/fake-guest-github.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestMentionReader } from '#src/services/github-guest/github-guest-mention-reader.ts';
import { GuestMentionPayloads } from '#src/services/github-guest/__tests__/support/guest-mention-payloads.ts';

const connectionId = '5b0e4d1c-0000-4000-8000-000000000001';
const repoPath = '/repos/acme-widgets/storefront';
const since = '2026-11-30T00:00:00Z';

class Fixture {
  readonly github = new FakeGuestGithub();
  readonly reader = new GithubGuestMentionReader({
    reads: new EtagGithubConditionalReads({ transport: this.github.transport }),
  });

  constructor(props: { items: readonly GuestJson[]; total?: number }) {
    this.github
      .on({
        method: 'GET',
        path: '/user',
        reply: { body: { login: 'Ada-Example' } },
      })
      .on({
        method: 'GET',
        path: '/search/issues',
        reply: {
          body: GuestMentionPayloads.search(props.items, props.total),
        },
      });
  }

  read() {
    return this.reader.read({
      connectionId,
      organization: 'acme-widgets',
      token: 'github_pat_acme_widgets_fake',
      since,
    });
  }
}

describe('GithubGuestMentionReader searching', () => {
  it('searches mentions of the person in the organization, naming only the day it reads from', async () => {
    const fixture = new Fixture({ items: [] });

    await fixture.read();

    const [search] = fixture.github.callsTo({
      method: 'GET',
      path: '/search/issues',
    });
    expect(search?.query.get('q')).toBe(
      'mentions:@me archived:false org:acme-widgets updated:>=2026-11-30',
    );
    expect(fixture.github.calls.every(({ method }) => method === 'GET')).toBe(
      true,
    );
  });

  it('says it is truncated when more matched than it looked at', async () => {
    const fixture = new Fixture({ items: [], total: 120 });

    expect((await fixture.read()).truncated).toBe(true);
  });

  it('skips an issue or pull request not updated since the read began', async () => {
    const fixture = new Fixture({
      items: [
        GuestMentionPayloads.searchItem({
          nodeId: 'I_quiet',
          number: 9,
          body: '@ada-example',
          updatedAt: '2026-11-20T09:00:00Z',
        }),
      ],
    });

    const read = await fixture.read();

    expect(read.mentions).toEqual([]);
    expect(
      fixture.github.callsTo({
        method: 'GET',
        path: `${repoPath}/issues/9/comments`,
      }),
    ).toEqual([]);
  });
});

describe('GithubGuestMentionReader what it keeps', () => {
  it('keeps the comments that name the person since the read began, with their author and link', async () => {
    const fixture = new Fixture({
      items: [
        GuestMentionPayloads.searchItem({
          nodeId: 'I_3',
          number: 3,
          body: 'cc @ada-example',
        }),
      ],
    });
    fixture.github.on({
      method: 'GET',
      path: `${repoPath}/issues/3/comments`,
      reply: {
        body: [
          GuestMentionPayloads.comment({
            nodeId: 'IC_named',
            body: 'Thoughts, @ada-example?',
            createdAt: '2026-12-01T10:00:00Z',
          }),
          GuestMentionPayloads.comment({
            nodeId: 'IC_other',
            body: 'Thoughts, @someone-else?',
            createdAt: '2026-12-01T10:05:00Z',
          }),
          GuestMentionPayloads.comment({
            nodeId: 'IC_old',
            body: 'Thoughts, @ada-example?',
            createdAt: '2026-11-29T10:00:00Z',
          }),
        ],
      },
    });

    const read = await fixture.read();

    expect(read.viewerLogin).toBe('Ada-Example');
    expect(read.truncated).toBe(false);
    expect(read.mentions).toMatchObject([
      {
        provider: 'github',
        externalId: 'IC_named',
        kind: 'comment',
        author: { handle: 'grace-example', accountType: 'User' },
        text: 'Thoughts, @ada-example?',
        subject: 'acme-widgets/storefront#3 item 3',
        createdAt: '2026-12-01T10:00:00Z',
      },
    ]);
  });
});

describe('GithubGuestMentionReader pull requests', () => {
  it('asks a pull request for its reviews and review comments as well', async () => {
    const fixture = new Fixture({
      items: [
        GuestMentionPayloads.searchItem({
          nodeId: 'PR_4',
          number: 4,
          pull: true,
        }),
      ],
    });
    fixture.github
      .on({
        method: 'GET',
        path: `${repoPath}/issues/4/comments`,
        reply: { body: [] },
      })
      .on({
        method: 'GET',
        path: `${repoPath}/pulls/4/reviews`,
        reply: {
          body: [
            GuestMentionPayloads.review({
              nodeId: 'PRR_named',
              body: 'Waiting on @ada-example',
              submittedAt: '2026-12-01T11:00:00Z',
            }),
            GuestMentionPayloads.review({
              nodeId: 'PRR_pending',
              body: 'Draft for @ada-example',
              submittedAt: null,
            }),
          ],
        },
      })
      .on({
        method: 'GET',
        path: `${repoPath}/pulls/4/comments`,
        reply: {
          body: [
            GuestMentionPayloads.comment({
              nodeId: 'PRRC_named',
              body: '@ada-example intended?',
              createdAt: '2026-12-01T11:30:00Z',
            }),
          ],
        },
      });

    const read = await fixture.read();

    expect(
      read.mentions.map(({ externalId, kind }) => [externalId, kind]).sort(),
    ).toEqual([
      ['PRRC_named', 'comment'],
      ['PRR_named', 'review'],
    ]);
  });
});
