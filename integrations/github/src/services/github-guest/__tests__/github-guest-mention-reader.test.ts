import { describe, expect, it } from 'vitest';

import {
  GuestMentionFixture,
  repoPath,
} from '#src/services/github-guest/__tests__/support/guest-mention-fixture.ts';
import { GuestMentionPayloads } from '#src/services/github-guest/__tests__/support/guest-mention-payloads.ts';

describe('GithubGuestMentionReader searching', () => {
  it('searches mentions of the person in the organization, oldest update first, naming only the day it reads from', async () => {
    const fixture = new GuestMentionFixture({ items: [] });

    await fixture.read();

    const [search] = fixture.github.callsTo({
      method: 'GET',
      path: '/search/issues',
    });
    expect(search?.query.get('q')).toBe(
      'mentions:@me archived:false org:acme-widgets updated:>=2026-11-30',
    );
    expect(search?.query.get('sort')).toBe('updated');
    expect(search?.query.get('order')).toBe('asc');
    expect(fixture.github.calls.every(({ method }) => method === 'GET')).toBe(
      true,
    );
  });
});

describe('GithubGuestMentionReader paging', () => {
  it('follows the search to its next page and keeps a mention found there', async () => {
    const quiet = GuestMentionPayloads.fullPage(
      'I_quiet',
      '2026-11-20T09:00:00Z',
    );
    const fixture = new GuestMentionFixture({
      search: (page) =>
        GuestMentionPayloads.search(
          page === 1
            ? quiet
            : [
                GuestMentionPayloads.searchItem({
                  nodeId: 'I_late',
                  number: 3,
                }),
              ],
          51,
        ),
    });
    fixture.commentsOn(3, [
      GuestMentionPayloads.comment({
        nodeId: 'IC_late',
        body: 'Over to you, @ada-example',
        createdAt: '2026-12-01T10:00:00Z',
      }),
    ]);

    const read = await fixture.read();

    expect(
      fixture.github
        .callsTo({ method: 'GET', path: '/search/issues' })
        .map(({ query }) => query.get('page')),
    ).toEqual(['1', '2']);
    expect(read.mentions.map(({ externalId }) => externalId)).toEqual([
      'IC_late',
    ]);
    expect(read.truncated).toBe(false);
    expect(read.resumeFrom).toBeNull();
  });
});

describe('GithubGuestMentionReader resuming', () => {
  it('says where the next read starts when more matched than the pages it may read', async () => {
    const full = GuestMentionPayloads.fullPage(
      'I_busy',
      '2026-12-01T09:00:00Z',
      3,
    );
    const fixture = new GuestMentionFixture({
      search: () => GuestMentionPayloads.search(full, 900),
    });
    fixture.commentsOn(3, []);

    const read = await fixture.read();

    expect(
      fixture.github.callsTo({ method: 'GET', path: '/search/issues' }),
    ).toHaveLength(5);
    expect(read.truncated).toBe(true);
    expect(read.resumeFrom).toBe('2026-12-01T09:00:00Z');
  });

  it('still says where to go on when a page ends before the moment it was asked to read from', async () => {
    const quiet = GuestMentionPayloads.fullPage(
      'I_quiet',
      '2026-11-20T09:00:00Z',
    );
    const fixture = new GuestMentionFixture({
      search: () => GuestMentionPayloads.search(quiet, 900),
    });

    expect((await fixture.read()).resumeFrom).toBe('2026-11-20T09:00:00Z');
  });
});

describe('GithubGuestMentionReader continuing a cut-short read', () => {
  it('searches a continued read from the second it stopped at, and still keeps comments written before that', async () => {
    const fixture = new GuestMentionFixture({
      items: [
        GuestMentionPayloads.searchItem({
          nodeId: 'I_reached_later',
          number: 3,
          updatedAt: '2026-12-01T09:00:00Z',
        }),
      ],
    });
    fixture.commentsOn(3, [
      GuestMentionPayloads.comment({
        nodeId: 'IC_before_resume',
        body: 'Over to you, @ada-example',
        createdAt: '2026-12-01T06:30:00Z',
      }),
      GuestMentionPayloads.comment({
        nodeId: 'IC_before_window',
        body: 'Over to you, @ada-example',
        createdAt: '2026-11-29T06:30:00Z',
      }),
    ]);

    const read = await fixture.read({
      updatedFrom: '2026-12-01T08:00:00.000Z',
    });

    const [search] = fixture.github.callsTo({
      method: 'GET',
      path: '/search/issues',
    });
    expect(search?.query.get('q')).toBe(
      'mentions:@me archived:false org:acme-widgets updated:>=2026-12-01T08:00:00Z',
    );
    expect(read.mentions.map(({ externalId }) => externalId)).toEqual([
      'IC_before_resume',
    ]);
  });
});

describe('GithubGuestMentionReader skipping', () => {
  it('skips an issue or pull request not updated since the read began', async () => {
    const fixture = new GuestMentionFixture({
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
    const fixture = new GuestMentionFixture({
      items: [
        GuestMentionPayloads.searchItem({
          nodeId: 'I_3',
          number: 3,
          body: 'cc @ada-example',
        }),
      ],
    });
    fixture.commentsOn(3, [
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
    ]);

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

describe('GithubGuestMentionReader remembering answers', () => {
  it('asks for comments from the start of the day, so a second read of an unchanged issue is answered from memory', async () => {
    const fixture = new GuestMentionFixture({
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
        headers: { etag: '"comments-3"' },
        body: [
          GuestMentionPayloads.comment({
            nodeId: 'IC_named',
            body: 'Thoughts, @ada-example?',
            createdAt: '2026-12-01T10:00:00Z',
          }),
        ],
      },
    });

    const first = await fixture.read();
    const second = await fixture.read();

    const comments = fixture.github.callsTo({
      method: 'GET',
      path: `${repoPath}/issues/3/comments`,
    });
    expect(comments.map(({ query }) => query.get('since'))).toEqual([
      '2026-11-30T00:00:00Z',
      '2026-11-30T00:00:00Z',
    ]);
    expect(comments.map(({ ifNoneMatch }) => ifNoneMatch)).toEqual([
      null,
      '"comments-3"',
    ]);
    expect(second.mentions).toEqual(first.mentions);
    expect(second.mentions).toHaveLength(1);
  });
});

describe('GithubGuestMentionReader pull requests', () => {
  it('asks a pull request for its reviews and review comments as well', async () => {
    const fixture = new GuestMentionFixture({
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
