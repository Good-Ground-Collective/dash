import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeGuestOrganization,
  fakeGuestToken,
} from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import {
  acmeEpic,
  novaIdea,
} from '#src/connections/__tests__/support/jira-follow-support.ts';
import {
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import type { TwoWorkspaces } from '#src/connections/__tests__/support/workspaces/two-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const guestsUrl = '/api/github/guests';
const sitesUrl = '/api/jira/sites';
const missingId = '00000000-0000-4000-8000-0000000000c0';
const guestBody = {
  organization: fakeGuestOrganization,
  token: fakeGuestToken,
};
const siteBody = {
  site: fakeJiraSite,
  email: fakeJiraEmail,
  token: fakeJiraToken,
};

type App = Awaited<ReturnType<ConnectionsHarness['start']>>;
type Headers = ReturnType<typeof ConnectionsHarness.cookie>;

/** The routes and bodies the settings route tests share. */
export const workspaceSettings = {
  guestsUrl,
  sitesUrl,
  siteBody,
  missingId,
  missingSiteFollowsUrl: `${sitesUrl}/${missingId}/follows`,
} as const;

const errorSchema = z.object({ statusCode: z.literal(404) });

/** A guest token, a Jira site and one thing followed on it, added through the routes by whoever `headers` signs in. */
class WorkspaceEntries {
  static async added(app: App, headers: Headers) {
    const guest = await app.inject({
      method: 'POST',
      url: guestsUrl,
      headers,
      payload: guestBody,
    });
    const site = await app.inject({
      method: 'POST',
      url: sitesUrl,
      headers,
      payload: siteBody,
    });
    const siteId = site.json<{ id: string }>().id;
    await app.inject({
      method: 'POST',
      url: `${sitesUrl}/${siteId}/follows`,
      headers,
      payload: novaIdea,
    });
    return { guestId: guest.json<{ id: string }>().id, siteId };
  }

  static reads(siteId: string): string[] {
    return [guestsUrl, sitesUrl, `${sitesUrl}/${siteId}/follows`];
  }

  static search(siteId: string): string {
    return `${sitesUrl}/${siteId}/follow-search?q=onboarding`;
  }

  /** Every write that names a stored entry. */
  static writes(ids: { guestId: string; siteId: string }) {
    return [
      { method: 'DELETE', url: `${guestsUrl}/${ids.guestId}` },
      { method: 'DELETE', url: `${sitesUrl}/${ids.siteId}` },
      {
        method: 'POST',
        url: `${sitesUrl}/${ids.siteId}/follows`,
        payload: acmeEpic,
      },
      { method: 'DELETE', url: `${sitesUrl}/${ids.siteId}/follows/NOVA-1` },
    ] as const;
  }

  static expectUntouched(harness: ConnectionsHarness, siteId: string): void {
    expect(harness.githubGuestRows.rows.size).toBe(1);
    expect(harness.jiraSiteRows.rows.size).toBe(1);
    expect(harness.jiraFollowRows.rows.get(siteId)).toEqual([novaIdea]);
    expect(harness.followListener.changed).toEqual([siteId]);
  }

  static expectNoToken(responses: readonly { body: string }[]): void {
    const bodies = responses.map(({ body }) => body).join('');
    expect(bodies).not.toContain(fakeGuestToken);
    expect(bodies).not.toContain(fakeJiraToken);
  }
}

/** How the settings routes treat a workspace's guest tokens, Jira sites and follows, by who asks. */
export class WorkspaceEntryCases {
  static define(workspaces: TwoWorkspaces): void {
    WorkspaceEntryCases.member(workspaces);
    WorkspaceEntryCases.memberSearching(workspaces);
    WorkspaceEntryCases.owner(workspaces);
    WorkspaceEntryCases.otherWorkspace(workspaces);
  }

  private static member(workspaces: TwoWorkspaces): void {
    describe('the workspace’s guest tokens, Jira sites and follows for a member', () => {
      it('lists what an owner added', async () => {
        const harness = await workspaces.harness();
        const app = await harness.start();
        const { guestId, siteId } = await WorkspaceEntries.added(
          app,
          ConnectionsHarness.cookie(adaId),
        );
        harness.join({
          userId: graceId,
          workspaceId: foundingWorkspaceId,
          role: 'member',
        });
        const headers = ConnectionsHarness.cookie(graceId, foundingWorkspaceId);

        const responses = await Promise.all(
          WorkspaceEntries.reads(siteId).map((url) =>
            app.inject({ url, headers }),
          ),
        );

        expect(responses.map((response) => response.json<unknown>())).toEqual([
          { guests: [expect.objectContaining({ id: guestId })] },
          { sites: [expect.objectContaining({ id: siteId })] },
          { follows: [novaIdea] },
        ]);
        WorkspaceEntries.expectNoToken(responses);
      });

      it('refuses every removal and follow change, and changes nothing', async () => {
        const harness = await workspaces.harness();
        const app = await harness.start();
        const ids = await WorkspaceEntries.added(
          app,
          ConnectionsHarness.cookie(adaId),
        );
        harness.join({
          userId: graceId,
          workspaceId: foundingWorkspaceId,
          role: 'member',
        });
        const headers = ConnectionsHarness.cookie(graceId, foundingWorkspaceId);

        const responses = await Promise.all(
          WorkspaceEntries.writes(ids).map((write) =>
            app.inject({ ...write, headers }),
          ),
        );

        expect(responses.map(({ statusCode }) => statusCode)).toEqual(
          Array<number>(4).fill(403),
        );
        WorkspaceEntries.expectUntouched(harness, ids.siteId);
      });
    });
  }

  private static memberSearching(workspaces: TwoWorkspaces): void {
    describe('searching one of the workspace’s Jira sites as a member', () => {
      it('refuses to search a site an owner added, without asking Atlassian', async () => {
        const harness = await workspaces.harness();
        const app = await harness.start();
        const { siteId } = await WorkspaceEntries.added(
          app,
          ConnectionsHarness.cookie(adaId),
        );
        harness.join({
          userId: graceId,
          workspaceId: foundingWorkspaceId,
          role: 'member',
        });

        const response = await app.inject({
          url: WorkspaceEntries.search(siteId),
          headers: ConnectionsHarness.cookie(graceId, foundingWorkspaceId),
        });

        expect(response.statusCode).toBe(403);
        expect(harness.followableWorkSearch.searched).toEqual([]);
      });
    });
  }

  private static owner(workspaces: TwoWorkspaces): void {
    describe('the workspace’s guest tokens, Jira sites and follows for another owner', () => {
      it('lets an owner change and remove what a colleague added', async () => {
        const harness = await workspaces.harness();
        harness.join({
          userId: graceId,
          workspaceId: foundingWorkspaceId,
          role: 'owner',
        });
        const app = await harness.start();
        const ids = await WorkspaceEntries.added(
          app,
          ConnectionsHarness.cookie(graceId, foundingWorkspaceId),
        );
        const headers = ConnectionsHarness.cookie(adaId);

        const search = await app.inject({
          url: WorkspaceEntries.search(ids.siteId),
          headers,
        });
        const [guest, site, follow, unfollow] = WorkspaceEntries.writes(ids);
        const responses = [
          await app.inject({ ...follow, headers }),
          await app.inject({ ...unfollow, headers }),
          await app.inject({ ...guest, headers }),
          await app.inject({ ...site, headers }),
        ];

        expect(search.json()).toEqual({ matches: [novaIdea] });
        expect(responses.map(({ statusCode }) => statusCode)).toEqual([
          201, 200, 200, 200,
        ]);
        expect(harness.githubGuestRows.rows.size).toBe(0);
        expect(harness.jiraSiteRows.rows.size).toBe(0);
        WorkspaceEntries.expectNoToken(responses);
      });
    });
  }

  private static otherWorkspace(workspaces: TwoWorkspaces): void {
    describe('another workspace’s guest tokens, Jira sites and follows', () => {
      it('are not listed', async () => {
        const harness = await workspaces.harness();
        const app = await harness.start();
        await WorkspaceEntries.added(app, ConnectionsHarness.cookie(adaId));
        const headers = ConnectionsHarness.cookie(graceId);

        const guests = await app.inject({ url: guestsUrl, headers });
        const sites = await app.inject({ url: sitesUrl, headers });

        expect([guests.json(), sites.json()]).toEqual([
          { guests: [] },
          { sites: [] },
        ]);
      });

      it('answer every route about them as they answer an id that doesn’t exist, and stay as they were', async () => {
        const harness = await workspaces.harness();
        const app = await harness.start();
        const ids = await WorkspaceEntries.added(
          app,
          ConnectionsHarness.cookie(adaId),
        );
        const headers = ConnectionsHarness.cookie(graceId);
        const answers = async (named: typeof ids) => {
          const responses = await Promise.all(
            [
              ...WorkspaceEntries.writes(named),
              ...[
                ...WorkspaceEntries.reads(named.siteId).slice(2),
                WorkspaceEntries.search(named.siteId),
              ].map((url) => ({ method: 'GET', url }) as const),
            ].map((request) => app.inject({ ...request, headers })),
          );
          return responses.map((response) =>
            response.body
              .replaceAll(named.guestId, 'ID')
              .replaceAll(named.siteId, 'ID'),
          );
        };

        const theirs = await answers(ids);
        const missing = await answers({
          guestId: missingId,
          siteId: missingId,
        });

        expect(theirs).toEqual(missing);
        expect(
          theirs.map((body) => errorSchema.parse(JSON.parse(body))),
        ).toEqual(Array<object>(6).fill({ statusCode: 404 }));
        WorkspaceEntries.expectUntouched(harness, ids.siteId);
        expect(harness.followableWorkSearch.searched).toEqual([]);
      });
    });
  }
}
