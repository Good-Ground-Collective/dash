import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
test.describe.configure({ mode: 'serial' });

const mockups = 'Preview of Dense table, Benches layout v3';

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;
let stack: QuestionStackDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  stack = new QuestionStackDriver({ page, missionControl, briefing });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the card shows each artifact with its version, open comments and a lazy thumbnail per variant', async () => {
  await stack.open('ok', 'mockups');

  const artifact = stack.dialog().locator('[data-part="question-artifact"]');
  await expect(artifact).toContainText('Benches layout');
  await expect(artifact).toContainText('v3');
  await expect(artifact).toContainText('2 open comments');
  const image = stack.dialog().getByRole('img', { name: mockups });
  await expect(image).toHaveAttribute('loading', 'lazy');
  await expect
    .poll(() =>
      image.evaluate(
        (node) => node instanceof HTMLImageElement && node.naturalWidth,
      ),
    )
    .toBeGreaterThan(0);
  await expect(stack.variant('A')).toContainText('Recommended');
  await expect(stack.variant('B')).not.toContainText('Recommended');
  await expect(stack.variant('B')).toContainText('Grouped by bench');
  await expect(
    stack.dialog().getByRole('button', { name: 'Open', exact: true }),
  ).toBeVisible();
});

test('options linked to a variant show its key, and picking either one highlights its thumbnail', async () => {
  await stack.open('ok', 'mockups');
  await expect(stack.option(/^1 A Dense table/u)).toBeVisible();
  await expect(stack.option(/^2 B Grouped by bench/u)).toBeVisible();

  await stack.option(/^2 B Grouped by bench/u).click();
  await expect(stack.variant('B')).toHaveAttribute('data-selected', 'true');
  await expect(stack.variant('A')).toHaveAttribute('data-selected', 'false');

  await stack.option(/^1 A Dense table/u).click();
  await expect(stack.option(/^1 A Dense table/u, true)).toBeVisible();
  await expect(stack.variant('A')).toHaveAttribute('data-selected', 'true');
  await expect(stack.variant('B')).toHaveAttribute('data-selected', 'false');
});

test('a Choose question is answered from the card with its option buttons, and nothing opens', async () => {
  await stack.open('ok', 'mockups');

  await stack.option(/^2 B Grouped by bench/u).click();
  await stack.send().click();

  await expect(stack.dialog()).toHaveCount(0, { timeout: 8000 });
  const [sent] = await stack.received();
  expect(sent?.body.answers).toEqual([{ selected: ['Grouped by bench'] }]);
  await expect(page).toHaveURL(/\/$/u);
});

test('tapping a variant’s thumbnail on a phone opens the sheet at that variant and leaves the answer alone', async () => {
  await stack.open('ok', 'mockups');
  await page.setViewportSize({ width: 390, height: 844 });

  await stack
    .dialog()
    .getByRole('button', { name: 'Open Grouped by bench' })
    .click();

  const sheet = page.getByRole('dialog', { name: /^Sheet: / });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole('tab', { name: 'B Grouped by bench' }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(sheet.getByRole('button', { name: 'Choose B' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(await stack.received()).toEqual([]);
});

test('tapping a variant’s thumbnail on desktop opens Studio at that artifact', async () => {
  await stack.open('ok', 'mockups');

  await stack
    .dialog()
    .getByRole('button', { name: 'Open Grouped by bench' })
    .click();

  await expect(page).toHaveURL(/\/questions\/[^/?]+\?artifact=/u);
  await expect(page.getByRole('dialog', { name: /^Sheet: / })).toHaveCount(0);
});

test('a Choose question is answered from the card with the option keys', async () => {
  await stack.open('ok', 'mockups');

  await page.keyboard.press('1');
  await expect(stack.variant('A')).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('2');
  await expect(stack.variant('B')).toHaveAttribute('data-selected', 'true');
  await stack.send().click();

  await expect(stack.dialog()).toHaveCount(0, { timeout: 8000 });
  const [sent] = await stack.received();
  expect(sent?.body.answers).toEqual([{ selected: ['Grouped by bench'] }]);
});

test('keys pressed with an option focused answer its own question, not the next unanswered one', async () => {
  await stack.open('ok', 'mockups-pair');

  await stack.option(/^2 B Grouped by bench/u).click();
  await page.keyboard.press('1');

  await expect(stack.variant('A')).toHaveAttribute('data-selected', 'true');
  await expect(stack.option(/^1 This week/u, true)).toHaveCount(0);
});

test('Other and Later still answer without opening anything', async () => {
  await stack.open('ok', 'mockups');

  await stack.dialog().getByRole('button', { name: 'Something else…' }).click();
  await page.keyboard.type('a third one');
  await stack.send().click();

  await expect(stack.dialog()).toHaveCount(0, { timeout: 8000 });
  const [sent] = await stack.received();
  expect(sent?.body.answers).toEqual([{ selected: [], other: 'a third one' }]);
});

test('a new version refreshes the card in place and keeps the pick', async () => {
  await stack.open('ok', 'mockups');
  await stack.option(/^2 B Grouped by bench/u).click();

  await stack.post('open?item=ask-mockups-revised');

  await expect(stack.dialog()).toContainText('v4');
  await expect(stack.dialog()).toContainText('3 open comments');
  await expect(stack.option(/^2 B Grouped by bench/u, true)).toBeVisible();
  await expect(stack.variant('B')).toHaveAttribute('data-selected', 'true');
  await expect(stack.counter()).toHaveText('1 of 1');
});

test('a wide-only artifact on a phone shows its thumbnail, the answers and Open on desktop, which copies the Studio link', async () => {
  await stack.open('ok', 'wide-mockups');
  await page.setViewportSize({ width: 390, height: 844 });

  await expect(
    stack.dialog().getByRole('img', { name: /Preview of Dense table/u }),
  ).toBeVisible();
  await expect(
    stack.dialog().getByRole('button', { name: 'Something else…' }),
  ).toBeVisible();
  await expect(
    stack.dialog().getByRole('button', { name: 'Open', exact: true }),
  ).toHaveCount(0);
  await stack.dialog().getByRole('button', { name: 'Open on desktop' }).click();

  await expect(stack.status()).toContainText('Link copied');
  const copied = await page.evaluate(async () =>
    navigator.clipboard.readText(),
  );
  expect(copied).toMatch(/\/questions\/c0000000-0000-4000-8000-000000000034$/u);
  await stack.option(/^1 A Dense table/u).click();
  await stack.dialog().getByRole('button', { name: 'Send to plover' }).click();
  await expect(stack.dialog()).toHaveCount(0, { timeout: 8000 });
});

test('the copied Studio link opens the question on a desktop screen', async () => {
  await stack.open('ok', 'wide-mockups');
  await page.goto('/questions/c0000000-0000-4000-8000-000000000034');

  await expect(page).toHaveURL(
    /\/questions\/c0000000-0000-4000-8000-000000000034$/u,
  );
  const bar = page.locator('[data-part="studio-top-bar"]');
  await expect(bar).toBeVisible();
  await expect(
    bar.getByRole('button', { name: 'Compact', exact: true }),
  ).toBeDisabled();
  await expect(
    bar.getByRole('button', { name: 'Wide', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('a wide-only artifact on a desktop screen does not offer Open on desktop', async () => {
  await stack.open('ok', 'wide-mockups');

  await expect(
    stack.dialog().getByRole('img', { name: /Preview of Dense table/u }),
  ).toBeVisible();
  await expect(
    stack.dialog().getByRole('button', { name: 'Open on desktop' }),
  ).toHaveCount(0);
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode}: desktop and 390px have no horizontal scroll and 44px targets`, async ({}, testInfo) => {
    await page.request.post(`${missionControl}/api/auth/appearance/update`, {
      data: look,
    });
    await stack.open('ok', 'mockups');
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      look.theme,
    );
    await expect(page.locator('html')).toHaveAttribute('data-mode', look.mode);
    await expect(
      stack.dialog().getByRole('img', { name: mockups }),
    ).toBeVisible();
    await ScreenShot.attachPart({
      part: stack.dialog(),
      name: `${look.theme}-${look.mode}-desktop`,
      testInfo,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await stack.option(/^1 A Dense table/u).click();
    await stack
      .dialog()
      .getByRole('button', { name: 'Something else…' })
      .first()
      .click();

    expect(await stack.overflow()).toBeLessThanOrEqual(0);
    expect(await stack.footerBelowViewport()).toBeLessThanOrEqual(0);
    await expect(
      stack.dialog().getByRole('button', { name: 'Open', exact: true }),
    ).toBeVisible();
    const targets = stack.dialog().locator('button:not(:disabled)');
    for (const height of await targets.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    )) {
      expect(height).toBeGreaterThanOrEqual(44);
    }
    await ScreenShot.attachPart({
      part: stack.dialog(),
      name: `${look.theme}-${look.mode}-390`,
      testInfo,
    });
  });
}

test.afterAll(async () => {
  await page.request.post(`${missionControl}/api/auth/appearance/update`, {
    data: { theme: 'characters', mode: 'light' },
  });
});
