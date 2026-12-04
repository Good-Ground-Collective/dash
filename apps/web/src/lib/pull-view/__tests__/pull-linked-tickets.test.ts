import { describe, expect, it } from 'vitest';
import type { PullDetails } from '#lib/api/pull-details/pull-details-contracts.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import type { ObjectivesState } from '#lib/objectives/objectives-view.ts';
import { PullLinkedTickets } from '#lib/pull-view/pull-linked-tickets.ts';
import type { PullLiveState } from '#lib/pull-view/pull-view-types.ts';

const epic = SampleObjectives.epic({
  id: 'E_passkeys',
  title: 'Sign-in with passkeys',
  tasks: {
    items: [],
    total: 1,
    urls: ['https://github.com/acme-labs/api/issues/12'],
  },
});
const launch = SampleObjectives.initiative({ title: 'Launch', epics: [epic] });
const loaded: ObjectivesState = {
  status: 'loaded',
  objectives: SampleObjectives.objectives({ initiatives: [launch] }),
  githubConnected: true,
  anyInitiative: true,
};

class Tickets {
  static closing(repository: string, number: number, title: string) {
    return {
      repository,
      number,
      title,
      url: `https://github.com/${repository}/issues/${String(number)}`,
    };
  }

  static live(closingIssues: PullDetails['closingIssues']): PullLiveState {
    return {
      status: 'loaded',
      details: {
        id: 'PR_1',
        connectionKind: 'owned',
        description: { body: '', bodyHtml: '' },
        comments: [],
        reviews: [],
        reviewers: [],
        requestedReviewers: [],
        closingIssues,
        ticketLinks: { links: [], hasRules: false },
        truncated: false,
      },
    };
  }

  static of(props: {
    live: PullLiveState;
    objectives: ObjectivesState | null;
    pull?: Parameters<typeof SampleFeed.pull>[0];
  }) {
    return new PullLinkedTickets({
      found: { source: 'review', pull: SampleFeed.pull(props.pull) },
      live: props.live,
      objectives: props.objectives,
    }).list();
  }
}

describe('PullLinkedTickets placement', () => {
  it('places a closing issue under its epic and initiative, with their progress', () => {
    const [ticket] = Tickets.of({
      live: Tickets.live([
        Tickets.closing('acme-labs/api', 12, 'Add passkeys'),
      ]),
      objectives: loaded,
    });

    expect(ticket).toMatchObject({
      reference: 'acme-labs/api #12',
      title: 'Add passkeys',
      url: 'https://github.com/acme-labs/api/issues/12',
      placements: [
        {
          kind: 'epic',
          label: 'Epic',
          objective: {
            title: 'Sign-in with passkeys',
            href: epic.url,
            sourceLabel: 'GitHub',
          },
        },
        {
          kind: 'initiative',
          label: 'Initiative',
          objective: { title: 'Launch', href: launch.url },
        },
      ],
    });
    for (const placement of ticket?.placements ?? []) {
      expect(placement.objective.progress).not.toBeNull();
    }
  });

  it('matches the repository case-insensitively', () => {
    const [ticket] = Tickets.of({
      live: Tickets.live([
        Tickets.closing('Acme-Labs/API', 12, 'Add passkeys'),
      ]),
      objectives: loaded,
    });

    expect(ticket?.placements[0]?.objective.title).toBe(
      'Sign-in with passkeys',
    );
  });

  it('shows an issue no epic owns, or one of another repository, as a plain link', () => {
    const tickets = Tickets.of({
      live: Tickets.live([
        Tickets.closing('acme-labs/api', 99, 'Unowned'),
        Tickets.closing('acme-labs/web', 12, 'Same number elsewhere'),
      ]),
      objectives: loaded,
    });

    expect(tickets).toHaveLength(2);
    for (const ticket of tickets) {
      expect(ticket.placements).toEqual([]);
    }
    expect(tickets[1]?.url).toBe('https://github.com/acme-labs/web/issues/12');
  });
});

describe('PullLinkedTickets for a ticket outside GitHub', () => {
  it('shows a ticket that is not a GitHub issue as a plain link', () => {
    const [ticket] = Tickets.of({
      live: Tickets.live([
        {
          repository: 'acme-labs/api',
          number: 12,
          title: 'Tracked elsewhere',
          url: 'https://tracker.example.test/tickets/12',
        },
      ]),
      objectives: loaded,
    });

    expect(ticket).toMatchObject({
      url: 'https://tracker.example.test/tickets/12',
      placements: [],
    });
  });
});

describe('PullLinkedTickets without placements', () => {
  it('shows the issue links without placements when the objectives failed or were not read', () => {
    const live = Tickets.live([Tickets.closing('acme-labs/api', 12, 'Add')]);

    for (const objectives of [{ status: 'failed' } as const, null]) {
      const [ticket] = Tickets.of({ live, objectives });

      expect(ticket).toMatchObject({
        title: 'Add',
        placements: [],
      });
    }
  });

  it('has no tickets when the pull request closes nothing', () => {
    expect(Tickets.of({ live: Tickets.live([]), objectives: null })).toEqual(
      [],
    );
  });

  it('falls back to the stored closing issues, linked without a title, when the live read failed', () => {
    const [ticket] = Tickets.of({
      live: { status: 'failed', message: 'not read' },
      objectives: loaded,
      pull: { closingIssues: [{ repository: 'acme-labs/api', number: 12 }] },
    });

    expect(ticket).toMatchObject({
      reference: 'acme-labs/api #12',
      title: null,
      url: 'https://github.com/acme-labs/api/issues/12',
      placements: [{ kind: 'epic' }, { kind: 'initiative' }],
    });
  });
});

describe('PullLinkedTickets.mentionedIn', () => {
  const ticketLinks = {
    links: [
      {
        key: 'ABC-7',
        url: 'https://example.atlassian.net/browse/ABC-7',
        host: 'example.atlassian.net',
      },
      {
        key: 'OPS-2',
        url: 'https://tickets.example.com/ops/2',
        host: 'tickets.example.com',
      },
    ],
    hasRules: true,
  };

  function liveWith(links: PullDetails['ticketLinks']): PullLiveState {
    const live = Tickets.live([]);
    if (live.status !== 'loaded') throw new Error('expected a loaded read');
    return {
      status: 'loaded',
      details: { ...live.details, ticketLinks: links },
    };
  }

  it('labels each ticket with its key and host, in the order Mission Control found them', () => {
    expect(PullLinkedTickets.mentionedIn(liveWith(ticketLinks))).toEqual({
      links: [
        {
          key: 'ABC-7',
          label: 'ABC-7 · example.atlassian.net',
          url: 'https://example.atlassian.net/browse/ABC-7',
        },
        {
          key: 'OPS-2',
          label: 'OPS-2 · tickets.example.com',
          url: 'https://tickets.example.com/ops/2',
        },
      ],
      offerRules: false,
    });
  });

  it('offers to set up ticket links only when the connection has no rules', () => {
    const none = { links: [], hasRules: false };
    const unmatched = { links: [], hasRules: true };

    expect(PullLinkedTickets.mentionedIn(liveWith(none)).offerRules).toBe(true);
    expect(PullLinkedTickets.mentionedIn(liveWith(unmatched)).offerRules).toBe(
      false,
    );
  });

  it('finds nothing and offers nothing when the live read failed', () => {
    expect(
      PullLinkedTickets.mentionedIn({ status: 'failed', message: 'not read' }),
    ).toEqual({ links: [], offerRules: false });
  });
});
