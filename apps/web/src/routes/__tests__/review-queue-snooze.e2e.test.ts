import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const snoozeBodySchema = z.object({
  headSha: z.string(),
  until: z.iso.datetime(),
});

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

const firstTitle = 'Drop the legacy export job';

/** The review queue's snooze picker, button and Snoozed section. */
class Snooze {
  static group(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name, exact: true });
  }

  static button(title = firstTitle): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: `Snooze ${title}` });
  }

  static choice(label: string): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: new RegExp(`^${label}`, 'u') });
  }

  static section(): ReturnType<Page['locator']> {
    return page.locator('details.snoozed');
  }

  static reviewTab(): ReturnType<Page['getByRole']> {
    return page.getByRole('link', { name: /^Review requests/u });
  }

  static async openSection(): Promise<void> {
    await Snooze.section().locator('summary').click();
  }

  /** Snoozes the first request for 2 hours and shows it left its group. */
  static async snoozeFirstForTwoHours(): Promise<void> {
    await Snooze.button().click();
    await Snooze.choice('2 hours').click();
    await expect(Snooze.group('Needs a human')).not.toContainText(firstTitle);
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
});

test.beforeEach(async () => {
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/github?tab=review');
  await expect(Snooze.group('Needs a human')).toBeVisible();
  await page.locator('.queue[data-ready]').waitFor();
});

test('s opens the picker on the selected row, and choosing 2 hours sends the head and the time and moves the row', async () => {
  await page.keyboard.press('j');
  await expect(page.locator('[aria-current="true"]')).toContainText(firstTitle);
  const sent = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' && request.url().endsWith('/snooze'),
  );
  const before = Date.now();
  await page.keyboard.press('s');
  await expect(
    page.getByRole('dialog', { name: `Snooze ${firstTitle}` }),
  ).toBeVisible();
  await expect(Snooze.choice('Tomorrow')).toBeVisible();
  await expect(Snooze.choice('Monday')).toBeVisible();
  await Snooze.choice('2 hours').click();

  const body = snoozeBodySchema.parse((await sent).postDataJSON());
  expect(body.headSha).not.toBe('');
  const hours = (new Date(body.until).getTime() - before) / 3_600_000;
  expect(hours).toBeGreaterThan(1.99);
  expect(hours).toBeLessThan(2.1);
  await expect(Snooze.group('Needs a human')).not.toContainText(firstTitle);
  await expect(Snooze.section()).toContainText('Snoozed');
  await expect(Snooze.section()).toContainText('1');
});

test('the row’s Snooze button opens the picker too', async () => {
  await Snooze.snoozeFirstForTwoHours();

  await expect(Snooze.section()).toBeVisible();
});

test('s is ignored with no row selected and while the picker is open', async () => {
  await page.keyboard.press('s');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.keyboard.press('j');
  await page.keyboard.press('s');
  const dialog = page.getByRole('dialog', { name: `Snooze ${firstTitle}` });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('s');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(dialog).toBeVisible();
  await expect(page.locator('[aria-current="true"]')).toContainText(firstTitle);
});

test('snoozing a selected row that is not first selects the row after it', async () => {
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(page.locator('[aria-current="true"]')).toContainText(
    'Rotate the staging deploy key',
  );
  await page.keyboard.press('s');
  await Snooze.choice('2 hours').click();

  await expect(page.locator('[aria-current="true"]')).toContainText(
    'Rate-limit the public search',
  );
  await expect(Snooze.section()).toContainText('1');
});

test('the Snoozed section is collapsed, shows when each request wakes, and the tab count leaves it out', async () => {
  await expect(Snooze.section()).toHaveCount(0);
  await expect(Snooze.reviewTab()).toHaveText(
    /^Review requests\s*4\s*in total$/u,
  );

  await Snooze.snoozeFirstForTwoHours();
  await page.reload();
  await page.locator('.queue[data-ready]').waitFor();

  await expect(Snooze.reviewTab()).toHaveText(
    /^Review requests\s*3\s*in total$/u,
  );
  await expect(Snooze.section()).not.toHaveAttribute('open');
  await expect(Snooze.section().locator('.name')).toBeHidden();
  await Snooze.openSection();
  await expect(Snooze.section()).toContainText(firstTitle);
  await expect(Snooze.section()).toContainText(/Wakes in 2 hours/u);
});

test('the Review requests count follows a snooze and an unsnooze at once, with no reload', async () => {
  await expect(Snooze.reviewTab()).toHaveText(
    /^Review requests\s*4\s*in total$/u,
  );

  await Snooze.snoozeFirstForTwoHours();
  await expect(Snooze.reviewTab()).toHaveText(
    /^Review requests\s*3\s*in total$/u,
  );

  await Snooze.openSection();
  await page.getByRole('button', { name: `Unsnooze ${firstTitle}` }).click();
  await expect(Snooze.group('Needs a human')).toContainText(firstTitle);
  await expect(Snooze.reviewTab()).toHaveText(
    /^Review requests\s*4\s*in total$/u,
  );
});

test('Unsnooze returns the request to its group', async () => {
  await Snooze.snoozeFirstForTwoHours();
  await Snooze.openSection();
  const sent = page.waitForRequest(
    (request) =>
      request.method() === 'DELETE' && request.url().endsWith('/snooze'),
  );
  await page.getByRole('button', { name: `Unsnooze ${firstTitle}` }).click();

  await sent;
  await expect(Snooze.group('Needs a human')).toContainText(firstTitle);
  await expect(Snooze.section()).toHaveCount(0);
});

test('a failed snooze leaves the row in place with an alert', async () => {
  await page.request.post(
    `${missionControl}/integrations/github/__stub/snooze-refuse?on=true`,
  );
  await Snooze.button().click();
  await Snooze.choice('Tomorrow').click();

  await expect(page.getByRole('alert')).toHaveText(
    /Couldn.t snooze\. It.s still here, so try again\./u,
  );
  await expect(Snooze.group('Needs a human')).toContainText(firstTitle);
  await expect(Snooze.section()).toHaveCount(0);
  await expect(Snooze.reviewTab()).toHaveText(
    /^Review requests\s*4\s*in total$/u,
  );

  await page.request.post(
    `${missionControl}/integrations/github/__stub/snooze-refuse?on=false`,
  );
  await Snooze.button().click();
  await Snooze.choice('Tomorrow').click();
  await expect(Snooze.group('Needs a human')).not.toContainText(firstTitle);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('on a phone the picker is a bottom sheet with tall choices and no sideways scroll', async () => {
  await page.setViewportSize(phone);
  await page.goto('/github?tab=review');
  await page.locator('.queue[data-ready]').waitFor();

  await TapTargets.expectTallEnough(Snooze.button());
  await Snooze.button().click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  const box = await sheet.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(phone.height, 0);
  expect(box?.width).toBe(phone.width);
  for (const label of ['2 hours', 'Tomorrow', 'Monday']) {
    await TapTargets.expectTallEnough(Snooze.choice(label));
  }
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

  await Snooze.choice('2 hours').click();
  await expect(Snooze.group('Needs a human')).not.toContainText(firstTitle);
  await TapTargets.expectTallEnough(Snooze.section().locator('summary'));
});
