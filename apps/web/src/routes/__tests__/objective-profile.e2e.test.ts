import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone } from './support/layout/tap-targets.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test.afterEach(async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('the header names the engineer beside the source label, which keeps its text', async () => {
  await page.goto('/objectives/PVT_launch');

  const engineer = page.locator('[data-part="objective-engineer"]');
  await expect(engineer).toHaveText(/Grace Hopper/u);
  await expect(engineer).not.toContainText('from the idea');
  await expect(page.locator('[data-part="objective-source"]')).toHaveText(
    'GitHub Project',
  );
});

test('an objective with no engineer says so and shows no description', async () => {
  await page.goto('/objectives/PVT_docs');

  await expect(page.locator('[data-part="objective-engineer"]')).toHaveText(
    'No engineer',
  );
  await expect(page.locator('[data-part="objective-description"]')).toHaveCount(
    0,
  );
});

test('a Jira epic that took its idea’s engineer says so in muted text', async () => {
  await objectives.scenario('with-jira');
  await page.goto('/objectives/10011');

  const engineer = page.locator('[data-part="objective-engineer"]');
  await expect(engineer).toContainText('Katherine Johnson');
  await expect(engineer.getByText('from the idea')).toBeVisible();

  await page.goto('/objectives/10001');
  await expect(
    page.locator('[data-part="objective-engineer"]'),
  ).not.toContainText('from the idea');
  await objectives.scenario('populated');
});

test('an objective whose detail read fails still shows its header and source, with no engineer row or description', async () => {
  await page.goto('/objectives/E_billing');

  await expect(
    page.getByRole('heading', { name: 'Billing page' }),
  ).toBeVisible();
  await expect(page.locator('[data-part="objective-source"]')).toBeVisible();
  await expect(page.locator('[data-part="objective-engineer"]')).toHaveCount(0);
  await expect(page.getByText('No engineer')).toHaveCount(0);
  await expect(page.locator('[data-part="objective-description"]')).toHaveCount(
    0,
  );
});

test('a short description shows whole with no toggle', async () => {
  await page.goto('/objectives/E_passkeys');

  const description = page.locator('[data-part="objective-description"]');
  await expect(description).toContainText(
    'Passkey sign-in for every new account.',
  );
  await expect(description.getByRole('button')).toHaveCount(0);
});

for (const [label, size] of [
  ['desktop', { width: 1280, height: 800 }],
  ['390 px', phone],
] as const) {
  test(`at ${label} a sentence with a short list fits whole with no toggle and no clipping`, async () => {
    await page.setViewportSize(size);
    await page.goto('/objectives/E_invites');

    const description = page.locator('[data-part="objective-description"]');
    await expect(description).toContainText('Accepting an invite');
    await expect(description.getByRole('button')).toHaveCount(0);
    const body = description.locator('.body');
    const [scroll, client] = await body.evaluate((el) => [
      el.scrollHeight,
      el.clientHeight,
    ]);
    expect(scroll).toBeLessThanOrEqual((client ?? 0) + 1);
  });
}

for (const [label, size] of [
  ['desktop', { width: 1280, height: 800 }],
  ['390 px', phone],
] as const) {
  test(`at ${label} a sentence and a five-bullet list that make exactly six lines show whole with no toggle`, async () => {
    await page.setViewportSize(size);
    await page.goto('/objectives/E_exact');

    const description = page.locator('[data-part="objective-description"]');
    await expect(description).toContainText('Revoke an invite');
    await expect(description.getByRole('button')).toHaveCount(0);
    const [scroll, client] = await description
      .locator('.body')
      .evaluate((el) => [el.scrollHeight, el.clientHeight]);
    expect(scroll).toBeLessThanOrEqual((client ?? 0) + 1);
  });

  test(`at ${label} a sentence and a six-bullet list clamp to about six lines with Show more`, async () => {
    await page.setViewportSize(size);
    await page.goto('/objectives/E_longlist');

    const description = page.locator('[data-part="objective-description"]');
    await expect(
      description.getByRole('button', { name: 'Show more' }),
    ).toBeVisible();
    await objectives.expectSixLinesShown(description);
  });

  for (const [id, what] of [
    ['E_bullets', 'a sentence and five bullets that each wrap'],
    ['E_wrapped', 'a long wrapped paragraph with inline spans and a list'],
  ] as const) {
    test(`at ${label} ${what} clamp to six lines with Show more`, async () => {
      await page.setViewportSize(size);
      await page.goto(`/objectives/${id}`);

      const description = page.locator('[data-part="objective-description"]');
      await expect(
        description.getByRole('button', { name: 'Show more' }),
      ).toBeVisible();
      await objectives.expectSixLinesShown(description);
    });
  }
}

test('a long description sits below the progress bar, collapsed to about six lines until Show more', async () => {
  await page.goto('/objectives/PVT_launch');

  const description = page.locator('[data-part="objective-description"]');
  const progress = page.locator('[data-part="objective-progress"]');
  const toggle = description.getByRole('button', { name: 'Show more' });
  await expect(toggle).toBeVisible();
  const above = await progress.boundingBox();
  const collapsed = await description.boundingBox();
  expect(collapsed?.y ?? 0).toBeGreaterThan(
    (above?.y ?? 0) + (above?.height ?? 0) - 1,
  );

  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await objectives.expectSixLinesShown(description);
  await toggle.click();
  const expanded = await description.boundingBox();
  expect(expanded?.height ?? 0).toBeGreaterThan(collapsed?.height ?? 0);

  const less = description.getByRole('button', { name: 'Show less' });
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  await less.click();
  await expect(
    description.getByRole('button', { name: 'Show more' }),
  ).toBeVisible();
});

test('at 390 px the collapsed description still shows about six lines', async () => {
  await page.setViewportSize(phone);
  await page.goto('/objectives/PVT_launch');

  const description = page.locator('[data-part="objective-description"]');
  await expect(
    description.getByRole('button', { name: 'Show more' }),
  ).toBeVisible();
  await objectives.expectSixLinesShown(description);
});

test('raw HTML and script URLs in the description stay literal text', async () => {
  await page.goto('/objectives/PVT_launch');

  const description = page.locator('[data-part="objective-description"]');
  await description.getByRole('button', { name: 'Show more' }).click();
  await expect(description).toContainText("<script>alert('launch')</script>");
  await expect(description).toContainText('<b>bold</b>');
  await expect(description.locator('script, b')).toHaveCount(0);
  await expect(description.locator('a[href^="javascript:" i]')).toHaveCount(0);
});

test('at 390 px the description toggle and the header controls are 44 px tall', async () => {
  await page.setViewportSize(phone);
  await page.goto('/objectives/PVT_launch');

  const toggle = page
    .locator('[data-part="objective-description"]')
    .getByRole('button');
  await expect(toggle).toBeVisible();
  const box = await toggle.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await objectives.smallControls()).toEqual([]);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
