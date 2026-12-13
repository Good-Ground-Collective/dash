import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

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
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/objectives');
  const toggle = page
    .getByRole('button', { name: /epics in Public launch$/u })
    .first();
  const link = page.getByRole('link', { name: /^Public launch/u }).first();
  await expect(toggle).toBeVisible();
  const box = await toggle.boundingBox();
  const linkBox = await link.boundingBox();
  if (box === null || linkBox === null) {
    throw new Error('toggle or link not laid out');
  }
  const y = box.y + box.height / 2;
  const hit = await page.evaluate(
    ({ x0, x1, yy, cx }) => {
      const button = document.elementFromPoint(cx, yy)?.closest('button');
      const target = button?.getAttribute('aria-controls') ?? null;
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (let x = Math.max(0, x0); x < x1; x += 1) {
        const el = document.elementFromPoint(x, yy);
        if (el?.closest('button')?.getAttribute('aria-controls') === target) {
          min = Math.min(min, x);
          max = Math.max(max, x);
        }
      }
      const atLink = document.elementFromPoint(x1 + 1, yy);
      return { width: max - min + 1, link: atLink?.closest('a') !== null };
    },
    { x0: 0, x1: linkBox.x, yy: y, cx: box.x + box.width / 2 },
  );
  expect(hit.width).toBeGreaterThanOrEqual(44);
  expect(hit.link).toBe(true);
});
