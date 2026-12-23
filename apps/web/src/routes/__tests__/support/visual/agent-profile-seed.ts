import type { Page } from '@playwright/test';
import { z } from 'zod';

const accountsSchema = z.object({
  serviceAccounts: z.array(
    z.object({ id: z.string(), benchId: z.string().nullable() }),
  ),
});

/**
 * Gives the agent pages something to show: one agent with a persona, plugins, a default bench and
 * a connected GitHub App, and one archived.
 */
export class AgentProfileSeed {
  /** The first agent. The stub numbers profiles from one after each reset. */
  static readonly ID = 'a0000000-0000-4000-8000-000000000001';
  static readonly PATH = `/settings/agents/${AgentProfileSeed.ID}`;

  /** Signed in, and after the bench service accounts exist. */
  static async add(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const { page, missionControl } = props;
    const profiles = `${missionControl}/api/agent-profiles`;
    const create = async (name: string) =>
      page.request.post(profiles, {
        data: {
          name,
          persona: 'Keep pull requests small and say what you did not check.',
          plugins: ['flight-rules@flight-rules', 'dash-heartbeats@dash'],
        },
      });
    await create('Night shift');
    await create('Release notes');

    const listed = await page.request.post(
      `${missionControl}/api/auth/service-accounts/list`,
    );
    const benches = accountsSchema
      .parse(await listed.json())
      .serviceAccounts.filter(({ benchId }) => benchId !== null);
    await page.request.put(
      `${profiles}/a0000000-0000-4000-8000-000000000001/benches`,
      {
        data: {
          benches: benches.map(({ id }) => ({ benchId: id })),
          defaultBenchId: benches[0]?.id ?? null,
        },
      },
    );
    await page.request.put(
      `${profiles}/a0000000-0000-4000-8000-000000000001/github-app`,
      {
        data: {
          appId: '1234',
          slug: 'night-shift',
          installationId: '5678',
          privateKey:
            '-----BEGIN FAKE KEY-----\nnot-a-key\n-----END FAKE KEY-----',
        },
      },
    );
    await page.request.post(
      `${profiles}/a0000000-0000-4000-8000-000000000002/archive`,
    );
  }
}
