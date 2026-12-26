import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: AgentsHarness;

const question = { text: 'Which database?' };

beforeEach(async () => {
  served = await AgentsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  await served.stop();
});

class TwoWorkspaces {
  /** Puts Ada in a second workspace holding a lost agent and a major break of its own, beside a question asked in the founding one. */
  static async seed(): Promise<{
    elsewhere: string;
    here: string[];
    there: string[];
  }> {
    const userId = served.accounts.personIdOf({ email: 'ada@example.com' });
    const { id: elsewhere } = await served.accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: userId,
    });
    await served.heartbeat({ seq: 1, status: 'question', question });
    const asked = await served.openNeedsYou();
    const here = asked.map(({ id }) => id);
    const reportedBy = asked
      .map((item) => ('reportedBy' in item ? item.reportedBy : ''))
      .join('');

    const lost = await served.needsYouItems.open({
      workspaceId: elsewhere,
      reportedBy,
      sessionId: 'elsewhere',
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });
    const { opened } = await served.needsYouItems.replaceMajorBreaks({
      workspaceId: elsewhere,
      userId,
      connectionId: crypto.randomUUID(),
      broken: [
        {
          repository: 'acme/app',
          workflow: 'Deploy',
          branch: 'main',
          runNumber: 1,
          runUrl: 'https://github.com/acme/app/actions/runs/1',
          ranAt: new Date(),
        },
      ],
      isOver: () => false,
      idleBefore: new Date(0),
    });
    return {
      elsewhere,
      here,
      there: [lost?.id ?? '', ...opened.map(({ id }) => id)],
    };
  }

  static async switchTo(workspaceId: string): Promise<void> {
    await served.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie: served.cookie }),
      workspaceId,
    });
  }

  static async listed(): Promise<string[]> {
    return (await served.openNeedsYou()).map(({ id }) => id).toSorted();
  }
}

describe('Needs you for a member of two workspaces', () => {
  it('lists only the items of the active workspace', async () => {
    const { elsewhere, here, there } = await TwoWorkspaces.seed();

    await expect(TwoWorkspaces.listed()).resolves.toEqual(here.toSorted());
    await TwoWorkspaces.switchTo(elsewhere);

    await expect(TwoWorkspaces.listed()).resolves.toEqual(there.toSorted());
  });

  it.each(['the founding workspace', 'another workspace'])(
    'answers a dismissal made from %s of the other one’s item as for an unknown id, and changes nothing',
    async (viewing) => {
      const { elsewhere, here, there } = await TwoWorkspaces.seed();
      const away = viewing === 'another workspace';
      const otherWorkspacesItem = away ? here[0] : there[0];
      if (away) {
        await TwoWorkspaces.switchTo(elsewhere);
      }
      const before = structuredClone(served.needsYouItems.items);
      served.published.length = 0;

      const hidden = await served.dismissNeedsYou({
        id: otherWorkspacesItem ?? '',
      });
      const unknown = await served.dismissNeedsYou({ id: crypto.randomUUID() });

      expect(hidden).toEqual(unknown);
      expect(hidden.statusCode).toBe(404);
      expect(served.needsYouItems.items).toEqual(before);
      expect(served.published).toEqual([]);
    },
  );

  it('names the dismissed item’s workspace to the live feed, and not in the event data', async () => {
    const { elsewhere, there } = await TwoWorkspaces.seed();
    await TwoWorkspaces.switchTo(elsewhere);
    served.published.length = 0;

    await served.dismissNeedsYou({ id: there[0] ?? '' });

    expect(served.published).toEqual([
      expect.objectContaining({
        type: 'needs-you.resolved',
        audience: {
          kind: 'person',
          userId: served.accounts.personIdOf({ email: 'ada@example.com' }),
          workspaceId: elsewhere,
        },
      }),
    ]);
    expect(served.published[0]?.data).not.toHaveProperty('workspaceId');
  });
});

describe('Needs you without an active workspace', () => {
  const requests = [
    {
      request: 'listing',
      send: (cookie: string) => served.needsYou({ headers: { cookie } }),
    },
    {
      request: 'dismissing',
      send: (cookie: string) =>
        served.dismissNeedsYou({
          id: crypto.randomUUID(),
          headers: { cookie },
        }),
    },
  ];

  it.each(requests)(
    'answers 409 to $request by someone in no workspace',
    async ({ send }) => {
      const cookie = await served.accounts.signIn({
        email: 'grace@example.com',
        inNoWorkspace: true,
      });

      await expect(send(cookie)).resolves.toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
    },
  );

  it.each(requests)(
    'answers 409 to $request in a workspace the person has left',
    async ({ send }) => {
      served.accounts.workspaces.removeMember({
        userId: served.accounts.personIdOf({ email: 'ada@example.com' }),
        workspaceId: foundingWorkspaceId,
      });

      await expect(send(served.cookie)).resolves.toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
    },
  );
});
