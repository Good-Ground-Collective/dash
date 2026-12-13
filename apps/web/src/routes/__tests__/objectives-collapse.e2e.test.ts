import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

class Objectives {
  static async connectPopulated(): Promise<void> {
    for (const stub of ['scenario?name=linked', 'feed?name=populated']) {
      await page.request.post(
        `${missionControl}/integrations/github/__stub/${stub}`,
      );
    }
    await page.request.post(
      `${missionControl}/objectives/__stub/scenario?name=populated`,
    );
  }

  static panel(): Locator {
    return page.getByRole('region', { name: 'Today’s focus' });
  }

  static epics(initiative: string): Locator {
    return page.getByRole('list', { name: `Epics in ${initiative}` });
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await Objectives.connectPopulated();
});

test('an initiative folds its epics away, keeps its title, and stays folded after a reload', async () => {
  await page.goto('/');
  const fold = Objectives.panel().getByRole('button', {
    name: 'Hide epics in Public launch',
  });
  await expect(fold).toHaveAttribute('aria-expanded', 'true');

  await fold.click();

  await expect(Objectives.epics('Public launch')).toBeHidden();
  await expect(
    Objectives.panel().getByRole('link', { name: /^Public launch/u }),
  ).toBeVisible();
  await page.reload();
  await expect(
    Objectives.panel().getByRole('button', {
      name: 'Show epics in Public launch',
    }),
  ).toHaveAttribute('aria-expanded', 'false');
  await expect(Objectives.epics('Public launch')).toBeHidden();

  await page.goto('/objectives');
  await expect(
    page.getByRole('button', { name: 'Show epics in Public launch' }),
  ).toHaveAttribute('aria-expanded', 'false');

  await page
    .getByRole('button', { name: 'Show epics in Public launch' })
    .click();
  await expect(Objectives.epics('Public launch')).toBeVisible();
});

test('at 390px the toggle hit area is at least 44px wide and stops at the title link', async () => {
  await page.setViewportSize(phone);
  await page.goto('/objectives');
  const toggle = page
    .getByRole('button', { name: /epics in Public launch$/u })
    .first();
  const link = page.getByRole('link', { name: /^Public launch/u }).first();
  await expect(toggle).toBeVisible();

  const toggleBox = await toggle.boundingBox();
  const linkBox = await link.boundingBox();
  if (toggleBox === null || linkBox === null) {
    throw new Error('toggle or link not laid out');
  }
  const rowMiddle = toggleBox.y + toggleBox.height / 2;
  const toggleCentre = toggleBox.x + toggleBox.width / 2;
  const scanEnd = linkBox.x;
  const hitWidth = await page.evaluate(
    ({ scanEnd: end, rowMiddle: y, toggleCentre: centre }) => {
      const owner = document
        .elementFromPoint(centre, y)
        ?.closest('button')
        ?.getAttribute('aria-controls');
      let first = Number.POSITIVE_INFINITY;
      let last = Number.NEGATIVE_INFINITY;
      for (let x = 0; x < end; x += 1) {
        const hit = document.elementFromPoint(x, y)?.closest('button');
        if (owner != null && hit?.getAttribute('aria-controls') === owner) {
          first = Math.min(first, x);
          last = Math.max(last, x);
        }
      }
      return last < first ? 0 : last - first + 1;
    },
    { scanEnd, rowMiddle, toggleCentre },
  );

  expect(hitWidth).toBeGreaterThanOrEqual(44);
  await TapTargets.expectLeavesNeighbourClickable(toggle, link);
});
