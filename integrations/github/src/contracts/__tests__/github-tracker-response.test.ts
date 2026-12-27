import type { TrackerQuery, TrackerSnapshot } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import { LlmContextBodies } from '#src/__tests__/support/llm-context/llm-context-bodies.ts';
import { mappedFields } from '#src/__tests__/support/tracker-field-nodes/tracker-field-nodes.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const organisation: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  projectIds: ['PVT_1'],
};

const host = LlmContextBodies.marked('host');

/** One Project whose README is `readme`, holding one epic with tickets numbered from 11. */
class MarkedProject {
  static github(props: {
    readme?: string;
    shortDescription?: string;
    epic?: string;
    tickets?: readonly string[];
    projects?: number;
  }): FakeGithubGraphql {
    const items = [
      TrackerNodes.epicItem({
        number: 10,
        ...(props.epic !== undefined && { body: props.epic }),
        tickets: (props.tickets ?? []).map((body, index) =>
          TrackerNodes.ticket({ number: 11 + index, body }),
        ),
      }),
    ];
    const projects = Array.from({ length: props.projects ?? 1 }, (_, index) =>
      TrackerNodes.project({
        number: index + 1,
        readme: props.readme ?? null,
        shortDescription: props.shortDescription ?? null,
      }),
    );
    return TrackerGithub.servingTickets({
      github: new FakeGithubGraphql()
        .on({
          operation: 'DashProjectsById',
          reply: () => TrackerNodes.projects({ nodes: projects }),
        })
        .on({
          operation: 'DashProjectEpics',
          reply: () => TrackerNodes.epics({ nodes: items }),
        }),
      items: () => items,
    });
  }

  static marks(snapshot: TrackerSnapshot) {
    const of = ({ sandbox }: { sandbox?: unknown }) => sandbox;
    return {
      initiatives: snapshot.initiatives.map(of),
      epics: snapshot.epics.map(of),
      tickets: snapshot.tickets.map(of),
    };
  }

  static async read(props: Parameters<typeof MarkedProject.github>[0]) {
    return MarkedProject.marks(
      await MarkedProject.github(props).tracker().read(organisation),
    );
  }
}

describe('sandbox marks read from GitHub', () => {
  it('reads the mark of the initiative, the epic and each ticket', async () => {
    await expect(
      MarkedProject.read({
        readme: host,
        epic: LlmContextBodies.marked('container'),
        tickets: [host, 'No block here'],
      }),
    ).resolves.toEqual({
      initiatives: ['host'],
      epics: ['container'],
      tickets: ['host', null],
    });
  });

  it('reads unmarked bodies as null, and a mark in a short description as none', async () => {
    await expect(
      MarkedProject.read({
        shortDescription: host,
        epic: 'Epic body',
        tickets: [''],
      }),
    ).resolves.toEqual({
      initiatives: [null],
      epics: [null],
      tickets: [null],
    });
  });

  it('reads a block past the 20,000 characters a description is cut to', async () => {
    const long = `${'x'.repeat(25_000)}\n\n${host}`;

    await expect(
      MarkedProject.read({ readme: long, epic: long, tickets: [long] }),
    ).resolves.toEqual({
      initiatives: ['host'],
      epics: ['host'],
      tickets: ['host'],
    });
  });

  it('reads the tickets beside one whose block is unknown or malformed', async () => {
    await expect(
      MarkedProject.read({
        tickets: [
          LlmContextBodies.marked('Host'),
          LlmContextBodies.context('sandbox: "host'),
          host,
        ],
      }),
    ).resolves.toMatchObject({ tickets: [null, null, 'host'] });
  });
});

describe('sandbox marks across GitHub’s queries', () => {
  it('keeps the epic’s mark when several Projects hold it', async () => {
    const github = MarkedProject.github({ epic: host, projects: 2 });

    const snapshot = await github
      .tracker()
      .read({ ...organisation, projectIds: ['PVT_1', 'PVT_2'] });

    expect(snapshot.epics).toEqual([
      expect.objectContaining({
        sandbox: 'host',
        initiativeIds: ['PVT_1', 'PVT_2'],
      }),
    ]);
  });

  it('asks for bodies by id in the details queries, not under every epic’s sub-issues', async () => {
    const github = MarkedProject.github({ tickets: [host] });

    await github.tracker().read(organisation);

    expect(github.documents.get('DashTicketDetails')).toMatch(/\bbody\b/u);
    expect(github.documents.get('DashProjectEpics')).toMatch(
      /subIssues\(first: \$tickets\) \{ totalCount nodes \{ (?![^}]*\bbody\b)/u,
    );
  });

  it('reads the marks of a personal account’s tickets and epics', async () => {
    const snapshot = await TrackerGithub.personal({ body: host })
      .tracker()
      .read({
        installationId: '42',
        account: { login: 'ada', kind: 'user' },
        projectsToken: 'ghp_fake_projects_token',
        projectIds: ['PVT_1'],
      });

    expect(snapshot.epics.map(({ sandbox }) => sandbox)).toEqual([
      'host',
      null,
    ]);
    expect(snapshot.tickets.map(({ sandbox }) => sandbox)).toEqual([
      'host',
      null,
    ]);
  });

  it('reads the mark of a ticket whose fields are mapped', async () => {
    const github = MarkedProject.github({ tickets: [host] });

    const snapshot = await github
      .tracker()
      .read({ ...organisation, fieldMapping: { acme: mappedFields } });

    expect(github.documents.has('DashMappedTicketDetails')).toBe(true);
    expect(snapshot.tickets.map(({ sandbox }) => sandbox)).toEqual(['host']);
  });

  it('gives a ticket GitHub no longer answers for no mark', async () => {
    const github = MarkedProject.github({ tickets: [host] }).on({
      operation: 'DashTicketDetails',
      reply: () => TrackerNodes.ticketDetails({ items: [], ids: ['I_11'] }),
    });

    const snapshot = await github.tracker().read(organisation);

    expect(snapshot.tickets.map(({ sandbox }) => sandbox)).toEqual([null]);
  });
});
