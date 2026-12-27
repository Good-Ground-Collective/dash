import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

const widths = [
  { suffix: '', viewport: desktop },
  { suffix: '-390', viewport: phone },
];

const pages = [
  {
    name: 'settings-integrations-github',
    path: '/settings/integrations/github',
    content: (page: Page): Locator[] => [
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
      page.getByRole('list', { name: 'Jira sites' }).getByRole('listitem'),
    ],
  },
];

/**
 * The two integration pages at desktop and phone width, each holding a connected row, then back
 * to the desktop viewport.
 */
export class IntegrationsCapture {
  static async capture(props: {
    page: Page;
    missionControl: string;
    name: string;
    testInfo: TestInfo;
  }): Promise<void> {
    const { page, testInfo } = props;
    await IntegrationsCapture.connect(props);

    for (const { suffix, viewport } of widths) {
      await page.setViewportSize(viewport);
      for (const captured of pages) {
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
    await page.setViewportSize(desktop);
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
  }
}
