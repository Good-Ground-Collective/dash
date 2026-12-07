import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

test.describe.configure({ mode: 'serial' });

const sheetName = 'Sheet: Which layout should the Benches page use?';

let page: Page;
let studio: QuestionStudioDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({ browser, baseURL, testInfo });
  page = studio.page;
});

test('below 40rem the same route renders the sheet, not Studio', async () => {
  await studio.open({ size: { width: 390, height: 844 } });

  const sheet = page.getByRole('dialog', { name: sheetName });
  await expect(sheet).toBeVisible();
  await expect(studio.studio()).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(1);
  expect(await studio.overflow()).toBeLessThanOrEqual(0);

  await sheet.getByRole('button', { name: 'Choose B' }).click();
  await sheet.getByRole('button', { name: /^Send/u }).click();
  await expect(sheet).toContainText('Sent to juniper. It resumes now.', {
    timeout: 8000,
  });
  const [sent] = await studio.stack.received();
  expect(sent?.body.answers).toEqual([{ selected: ['Grouped by bench'] }]);
});

test('a single variant on the phone has no variant label or tabs', async () => {
  await studio.open({
    scenario: 'studio-single',
    size: { width: 390, height: 844 },
  });

  const sheet = page.getByRole('dialog', { name: sheetName });
  await expect(
    page.locator('iframe[title="Benches layout, Dense table"]'),
  ).toBeVisible();
  await expect(sheet.getByRole('tab')).toHaveCount(0);
  await expect(sheet).not.toContainText('A · ');
  await expect(sheet).not.toContainText('Choose A');
  await expect(sheet.locator('[data-part="option-variant-key"]')).toHaveCount(
    0,
  );
  expect(await studio.overflow()).toBeLessThanOrEqual(0);
});

test('a document on the phone is a reading page with no width label, and nothing scrolls the page sideways', async () => {
  await studio.open({
    scenario: 'studio-document',
    size: { width: 390, height: 844 },
  });

  const sheet = page.getByRole('dialog', { name: sheetName });
  await expect(
    page.locator('iframe[title="Rollout notes, Plan"]'),
  ).toBeVisible();
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();
  await expect(sheet.getByRole('tab')).toHaveCount(0);
  await expect(sheet).not.toContainText('A · ');
  await expect(
    sheet.locator('[data-part="sheet-frame-label"]'),
  ).not.toContainText('compact');
  expect(await studio.overflow()).toBeLessThanOrEqual(0);

  const overflow = await studio
    .documentFrame()
    .locator('html')
    .evaluate((root) => root.scrollWidth - root.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const code = await studio
    .documentFrame()
    .locator('pre')
    .evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
  expect(code.scroll).toBeGreaterThan(code.client);
  const table = await studio
    .documentFrame()
    .locator('table')
    .evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
  expect(table.scroll).toBeGreaterThan(table.client);
});

test('a link naming the second artifact opens the phone sheet on it', async () => {
  await studio.open({
    scenario: 'studio-two',
    query: `?artifact=${QuestionStudioDriver.SECOND_ARTIFACT_ID}`,
    size: { width: 390, height: 844 },
  });

  const sheet = page.getByRole('dialog', { name: sheetName });
  await expect(sheet).toContainText('Sessions empty state');
  await expect(sheet).not.toContainText('Benches layout');
});

test('Back on the phone sheet goes to Needs you', async () => {
  await studio.open({ size: { width: 390, height: 844 } });
  const sheet = page.getByRole('dialog', { name: sheetName });

  await sheet.getByRole('button', { name: 'Back to the questions' }).click();

  await expect(page).toHaveURL(/\/\?needsYou=open$/u);
});

test('a wide-only question on a phone says it is built for a wide screen, not that it has no artifact', async () => {
  await studio.stack.post('scenario?name=wide-mockups');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/questions/c0000000-0000-4000-8000-000000000034');
  const message = page.locator('[data-part="studio-page"] .none');

  await expect(message).toContainText('built for a wide screen');
  await expect(message).not.toContainText('no artifact');
  await expect(message.getByRole('link', { name: 'Needs you' })).toBeVisible();
  expect(await studio.overflow()).toBeLessThanOrEqual(0);
});

test('widening the window past 40rem swaps the sheet for Studio', async () => {
  await studio.open({ size: { width: 390, height: 844 } });
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });

  await expect(studio.studio()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode}: Studio follows the theme, and the phone sheet has no horizontal scroll and 44px targets`, async ({}, testInfo) => {
    await page.request.post(
      `${studio.missionControl}/api/auth/appearance/update`,
      { data: look },
    );
    await studio.open();
    await studio.expectFrames();
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      look.theme,
    );
    await expect(page.locator('html')).toHaveAttribute('data-mode', look.mode);
    await expect(studio.frame('A').locator('html')).toHaveAttribute(
      'data-theme',
      look.theme,
    );
    await studio
      .column('A')
      .getByRole('button', { name: /^Choose this/u })
      .click();
    expect(await studio.overflow()).toBeLessThanOrEqual(0);
    await ScreenShot.attachPart({
      part: studio.studio(),
      name: `${look.theme}-${look.mode}-desktop`,
      testInfo,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    const sheet = page.getByRole('dialog', { name: /^Sheet: / });
    await expect(sheet).toBeVisible();
    expect(await studio.overflow()).toBeLessThanOrEqual(0);
    const targets = sheet.locator(
      'button:not(:disabled), a[href], [role="tab"]',
    );
    for (const height of await targets.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    )) {
      expect(height).toBeGreaterThanOrEqual(44);
    }
    await ScreenShot.attachPart({
      part: sheet,
      name: `${look.theme}-${look.mode}-390`,
      testInfo,
    });
  });
}

test.afterAll(async () => {
  await page.request.post(
    `${studio.missionControl}/api/auth/appearance/update`,
    { data: { theme: 'characters', mode: 'light' } },
  );
});
