import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

const siteListSchema = z.object({
  sites: z.array(z.object({ id: z.string() })),
});

const widths = [
  { suffix: '', viewport: desktop },
  { suffix: '-390', viewport: phone },
];

const githubPath = '/settings/integrations/github';

const unlinkedGithub = {
  name: 'settings-integrations-github-unlinked',
  path: githubPath,
  content: (page: Page): Locator[] => [
    page.getByRole('link', { name: 'Connect GitHub' }),
    page
      .getByRole('list', { name: 'GitHub installs' })
      .getByRole('listitem')
      .first(),
  ],
};

const pages = [
  {
    name: 'settings-integrations-github',
    path: githubPath,
    content: (page: Page): Locator[] => [
      page.getByRole('button', { name: /^Unlink GitHub account/u }),
      page
        .getByRole('list', { name: 'GitHub webhooks' })
        .getByText('Receiving'),
      page
        .getByRole('list', { name: 'GitHub installs' })
        .getByRole('listitem')
        .first(),
      page
        .getByRole('list', { name: 'Guest organizations' })
        .getByRole('listitem'),
    ],
  },
  {
    name: 'settings-integrations-jira',
    path: '/settings/integrations/jira',
    content: (page: Page): Locator[] => [
      page
        .getByRole('list', { name: 'Jira sites' })
        .getByRole('listitem')
        .first(),
      page.getByRole('list', { name: 'Jira webhooks' }).getByText('Receiving'),
      page
        .getByRole('list', { name: 'Jira webhooks' })
        .getByText('Not registered'),
    ],
  },
];

/**
 * The two integration pages at desktop and phone width, each holding a connected row, with one
 * Jira webhook receiving and one not registered, and the GitHub page again with the person's
 * account unlinked. Leaves the account linked and the viewport at desktop size.
 */
export class IntegrationsCapture {
  static async capture(props: {
    page: Page;
    missionControl: string;
    name: string;
    testInfo: TestInfo;
  }): Promise<void> {
    const { page } = props;
    await IntegrationsCapture.connect(props);

    await IntegrationsCapture.shoot({ ...props, captured: pages });
    await IntegrationsCapture.setGithub({ ...props, scenario: 'authorize' });
    await IntegrationsCapture.shoot({ ...props, captured: [unlinkedGithub] });
    await IntegrationsCapture.setGithub({ ...props, scenario: 'linked' });
    await page.setViewportSize(desktop);
  }

  private static async shoot(props: {
    page: Page;
    name: string;
    testInfo: TestInfo;
    captured: typeof pages;
  }): Promise<void> {
    const { page, testInfo } = props;
    for (const { suffix, viewport } of widths) {
      await page.setViewportSize(viewport);
      for (const captured of props.captured) {
        await page.goto(captured.path);
        for (const content of captured.content(page)) {
          await expect(content).toBeVisible();
        }
        await ScreenShot.attach({
          page,
          name: `${captured.name}${suffix}-${props.name}.png`,
          testInfo,
        });
      }
    }
  }

  private static async setGithub(props: {
    page: Page;
    missionControl: string;
    scenario: 'authorize' | 'linked';
  }): Promise<void> {
    await props.page.request.post(
      `${props.missionControl}/integrations/github/__stub/scenario?name=${props.scenario}`,
    );
  }

  private static async connect(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const { page, missionControl } = props;
    const added = [
      await page.request.post(`${missionControl}/api/github/guests`, {
        data: { organization: 'acme-widgets', token: 'ghp_synthetic_wxyz' },
      }),
      await page.request.post(`${missionControl}/api/jira/sites`, {
        data: {
          site: 'example-synthetic',
          email: 'dev@example.com',
          token: 'synthetic-token-abcd',
        },
      }),
    ];
    for (const response of added) expect(response.status()).toBe(201);
    await IntegrationsCapture.receive(props);
  }

  /** Registers the first site's webhook, delivers to it, and adds a second site without one. */
  private static async receive(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const { page, missionControl } = props;
    const sites = `${missionControl}/api/jira/sites`;
    const listed = siteListSchema.parse(
      await (await page.request.get(sites)).json(),
    );
    const registered = await page.request.post(
      `${sites}/${listed.sites[0]?.id ?? ''}/webhook`,
    );
    expect(registered.status()).toBe(201);
    await page.request.post(`${missionControl}/__stub/jira-webhooks/deliver`);
    const second = await page.request.post(sites, {
      data: {
        site: 'second-synthetic',
        email: 'dev@example.com',
        token: 'synthetic-token-wxyz',
      },
    });
    expect(second.status()).toBe(201);
  }
}
