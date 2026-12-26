import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const touchTarget = 44;

test.describe.configure({ mode: 'serial' });

let page: Page;
let briefing: BriefingDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    viewport: phone,
  });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl: missionControlUrl });
  await page.request.post(`${missionControlUrl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControlUrl}/api/auth/__stub/sign-in`);
  await briefing.scenario('ready');
});

test('the briefing card shows a stored briefing that still has a closing, with its opening and bulleted actions', async () => {
  await page.goto('/');

  const region = briefing.region();
  await expect(region.getByRole('listitem')).toHaveCount(2);
  await expect(region).toContainText('Two things need you today');
  await expect(region).toContainText('too thin to call');
  await expect(
    region.getByRole('list', { name: 'Actions' }).getByRole('link', {
      name: 'Add passkey sign-in',
    }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/api/pull/42');
});

test('the briefing card leaves out the closing when a fresh briefing has none', async () => {
  await briefing.scenario('ready');
  await page.goto('/');
  await briefing.listening();

  await briefing.control('replace');
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });

  const region = briefing.region();
  await expect(region).toContainText('Fresh read');
  await expect(region.getByRole('list', { name: 'Actions' })).toBeVisible();
  const content = region.locator('div.content');
  await expect(content.locator('p.closing')).toHaveCount(0);
  await expect(
    content.locator(':scope > *').filter({ hasText: /^\s*$/u }),
  ).toHaveCount(0);
});

test('on a phone the card has no sideways scroll and a full-size Regenerate', async () => {
  await page.goto('/');
  await expect(briefing.region()).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  const button = await briefing.regenerate().boundingBox();
  const card = await briefing.region().boundingBox();
  if (button === null || card === null) {
    throw new Error('The regenerate button and the card must both be laid out');
  }
  expect(overflow).toBeLessThanOrEqual(0);
  expect(button.height).toBeGreaterThanOrEqual(touchTarget);
  expect(card.x + card.width).toBeLessThanOrEqual(phone.width);
});

test('the generated line stays inside the card beside the title on a phone', async () => {
  await page.goto('/');

  const title = await briefing
    .region()
    .getByRole('heading', { name: 'Briefing' })
    .boundingBox();
  const generated = await briefing
    .region()
    .getByText(/^Generated /u)
    .boundingBox();
  const card = await briefing.region().boundingBox();
  if (title === null || generated === null || card === null) {
    throw new Error(
      'The title, the generated line and the card must be laid out',
    );
  }
  expect(generated.x).toBeGreaterThanOrEqual(title.x + title.width);
  expect(generated.x + generated.width).toBeLessThanOrEqual(
    card.x + card.width,
  );
});

const noWorkspace = 'No active workspace';

test('a re-read that finds no active workspace replaces the briefing with the notice', async () => {
  await briefing.scenario('ready');
  await page.goto('/');
  await briefing.listening();
  await expect(briefing.regenerate()).toBeVisible();

  await briefing.scenario('no-active-workspace');
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await briefing.expectOnly(noWorkspace);
});

test('Regenerate refused for having no active workspace lands on the notice', async () => {
  await briefing.scenario('ready');
  await page.goto('/');
  await briefing.listening();

  await briefing.scenario('no-active-workspace');
  await briefing.regenerate().click();

  await briefing.expectOnly(noWorkspace);
});

test('the spend panel says only that there is no active workspace', async () => {
  await briefing.scenario('no-active-workspace');
  await page.goto('/settings/briefings');

  await expect(
    page.getByRole('status').filter({ hasText: noWorkspace }),
  ).toHaveText(noWorkspace);
  await expect(
    page.getByRole('region', { name: 'AI briefing spend' }),
  ).toHaveCount(0);
});

for (const mode of ['light', 'dark']) {
  for (const { name, viewport } of [
    { name: 'desktop', viewport: desktop },
    { name: '390', viewport: phone },
  ]) {
    test(`the briefing card says only that there is no active workspace, ${mode} ${name}`, async ({}, testInfo) => {
      const { missionControlUrl } = projectSettingsSchema.parse(
        testInfo.project.metadata,
      );
      await briefing.scenario('no-active-workspace');
      await page.request.post(
        `${missionControlUrl}/api/auth/appearance/update`,
        { data: { theme: 'characters', mode } },
      );
      await page.setViewportSize(viewport);

      await page.goto('/');

      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await briefing.expectOnly(noWorkspace);
      await briefing.region().scrollIntoViewIfNeeded();
      await ScreenShot.attachWindow({
        page,
        name: `briefing-no-active-workspace-${name}-${mode}.png`,
        testInfo,
      });
    });
  }
}
