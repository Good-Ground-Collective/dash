import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ArtifactSheetDriver } from './support/live/needs-you/artifact-sheet-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
test.describe.configure({ mode: 'serial' });

const title = 'Sheet: Which layout should the Benches page use?';
const proposed =
  'Picked inside the artifact. Nothing goes to kestrel until you press Send.';

let page: Page;
let missionControl = '';
let stack: QuestionStackDriver;
let sheet: ArtifactSheetDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  const briefing = new BriefingDriver({ page, missionControl });
  stack = new QuestionStackDriver({ page, missionControl, briefing });
  sheet = new ArtifactSheetDriver({ page, stack });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('Open on a card on a phone replaces the Questions stack with a sheet named after the question', async () => {
  await sheet.open();

  await expect(page.getByRole('dialog', { name: title })).toBeVisible();
  await expect(stack.dialog()).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Needs you' })).toHaveCount(0);
});

test('the desktop drawer sits in the bottom-left corner at 26.25rem with a 12px inset, and has Back, N of M and Studio', async () => {
  await sheet.open();

  const box = await sheet.dialog().boundingBox();
  const viewport = page.viewportSize();
  expect(box?.x).toBe(12);
  expect(box?.width).toBe(420);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBe((viewport?.height ?? 0) - 12);
  await expect(
    sheet.dialog().getByRole('button', { name: 'Back to the questions' }),
  ).toBeVisible();
  await expect(sheet.dialog()).toContainText('1 of 1');
  await expect(
    sheet.dialog().getByRole('link', { name: 'Studio' }),
  ).toHaveAttribute('href', '/questions/c0000000-0000-4000-8000-000000000032');
  await expect(
    sheet.dialog().getByRole('button', { name: 'Show context' }),
  ).toHaveCount(0);
});

test('the header shows the agent, its repository and ticket chips, the mode, the question and its context', async () => {
  await sheet.open();

  const header = sheet.dialog().locator('[data-part="sheet-header"]');
  await expect(header).toContainText('kestrel');
  await expect(header.locator('[data-part="question-chip"]')).toHaveText([
    'dash',
    '#222',
  ]);
  await expect(header.locator('[data-part="sheet-mode"]')).toHaveText('Choose');
  await expect(header).toContainText(
    'Which layout should the Benches page use?',
  );
  await expect(header).toContainText(
    'Two mockups for the sessions list. Tell me which to build.',
  );
});

test('a question about an HTML mockup with no variant options shows the Comment mode', async () => {
  await sheet.open('markup');

  await expect(sheet.dialog().locator('[data-part="sheet-mode"]')).toHaveText(
    'Comment',
  );
  await expect(sheet.dialog().getByLabel('Reply')).toHaveCount(0);
  await expect(sheet.pick('Reply…')).toBeVisible();
});

test('an artifact without a version id shows Preview not ready and no frame', async () => {
  await sheet.open('unversioned', { frame: false });

  await expect(
    sheet.dialog().locator('[data-part="sheet-frame-missing"]'),
  ).toHaveText('Preview not ready');
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('the frame label names the file, its version and sandboxed, and the width it runs at', async () => {
  await sheet.open();

  const label = sheet.dialog().locator('[data-part="sheet-frame-label"]');
  await expect(label).toContainText('Benches layout · v3 · sandboxed');
  await expect(label).toContainText('compact');
});

test('the frame is sandboxed, on the artifact origin and as wide as the compact width', async () => {
  await sheet.open();

  const iframe = page.locator('iframe[title^="Benches layout"]');
  await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
  const source = new URL((await iframe.getAttribute('src')) ?? '');
  expect(source.origin).not.toBe(new URL(page.url()).origin);
  expect(source.searchParams.get('width')).toBe('420');
  expect(source.pathname).toBe('/v/e0000000-0000-4000-8000-000000000003/A');
});

test('the tabs switch the frame between the variants', async () => {
  await sheet.open();

  await expect(sheet.dialog().getByRole('tablist')).toBeVisible();
  await expect(sheet.tab('A Dense table')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(sheet.frame().getByRole('heading')).toHaveText(
    'Layout A: Dense table',
  );

  await sheet.tab('B Grouped by bench').click();
  await expect(sheet.tab('B Grouped by bench')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(sheet.frame().getByRole('heading')).toHaveText(
    'Layout B: Grouped by bench',
  );

  await sheet.tab('B Grouped by bench').press('ArrowLeft');
  await expect(sheet.frame().getByRole('heading')).toHaveText(
    'Layout A: Dense table',
  );
});

test('the controls are pinned under the frame: Choose A, Choose B, Other, Later and Send', async () => {
  await sheet.open();

  for (const name of ['Choose A', 'Choose B', 'Other…', 'Later']) {
    await expect(sheet.pick(name)).toBeVisible();
  }
  await expect(sheet.send()).toBeDisabled();
  await expect(
    sheet.dialog().getByRole('button', { name: 'Comment…' }),
  ).toHaveAttribute('aria-pressed', 'false');
});

test('a choice the artifact proposes fills in the controls and sends nothing until Send', async () => {
  await sheet.open();

  await sheet.tab('B Grouped by bench').click();
  await sheet
    .frame()
    .getByRole('button', { name: 'Propose Grouped by bench' })
    .click();

  await expect(sheet.status()).toContainText(proposed);
  await expect(sheet.pick('Choose B')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.pick('Choose A')).toHaveAttribute('aria-pressed', 'false');
  expect(await stack.received()).toEqual([]);

  await sheet.send().click();
  await expect(sheet.dialog()).toHaveCount(0, { timeout: 8000 });
  const [sent] = await stack.received();
  expect(sent?.body.answers).toEqual([{ selected: ['Grouped by bench'] }]);
});

test('a note the artifact proposes fills in the reply and sends nothing', async () => {
  await sheet.open();

  await sheet.frame().getByRole('button', { name: 'Propose a note' }).click();

  await expect(sheet.dialog().getByLabel('Other')).toHaveValue(
    'Tighten the rows',
  );
  await expect(sheet.status()).toContainText('Nothing goes to kestrel');
  expect(await stack.received()).toEqual([]);
});

test('Escape pressed inside the frame closes the sheet and gives focus back', async () => {
  await sheet.open();

  await sheet.frame().getByRole('heading').click();
  await page.keyboard.press('Escape');

  await expect(sheet.dialog()).toHaveCount(0);
  await expect(stack.dialog()).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /^Needs you, \d+ waiting$/u }),
  ).toBeFocused();
});

test('the keys 1 to 4 pick when focus is outside the frame', async () => {
  await sheet.open();

  await sheet.dialog().getByRole('link', { name: 'Studio' }).focus();
  await page.keyboard.press('2');

  await expect(sheet.pick('Choose B')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('1');
  await expect(sheet.pick('Choose A')).toHaveAttribute('aria-pressed', 'true');
});

test('Back returns to the Questions stack and keeps the pick', async () => {
  await sheet.open();
  await sheet.pick('Choose B').click();

  await sheet
    .dialog()
    .getByRole('button', { name: 'Back to the questions' })
    .click();

  await expect(sheet.dialog()).toHaveCount(0);
  await expect(stack.dialog()).toBeVisible();
  await expect(stack.variant('B')).toHaveAttribute('data-selected', 'true');
});

test('a new version reloads the frame in place and says so', async () => {
  await sheet.open();
  await sheet.tab('B Grouped by bench').click();
  const iframe = page.locator('iframe[title^="Benches layout"]');
  const before = await iframe.getAttribute('src');

  await stack.post('open?item=ask-mockups-revised');

  await expect(sheet.dialog()).toContainText('Updated to v4');
  await expect(
    sheet.dialog().locator('[data-part="sheet-frame-label"]'),
  ).toContainText('v4');
  await expect(iframe).not.toHaveAttribute('src', before ?? '');
  await expect(iframe).toHaveAttribute(
    'src',
    /\/v\/e0000000-0000-4000-8000-000000000004\/B\?/u,
  );
  await expect(sheet.tab('B Grouped by bench')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(sheet.dialog()).toHaveCount(1);
});

test('on a phone the sheet is full screen with Back, N of M and Show context', async () => {
  await sheet.open();
  await page.setViewportSize({ width: 390, height: 844 });

  const box = await sheet.dialog().boundingBox();
  expect(box).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
  await expect(
    sheet.dialog().getByRole('button', { name: 'Back to the questions' }),
  ).toBeVisible();
  await expect(sheet.dialog()).toContainText('1 of 1');
  await expect(
    sheet.dialog().getByRole('link', { name: 'Studio' }),
  ).toHaveCount(0);
  const context = sheet.dialog().getByText('Two mockups for the sessions list');
  await expect(context).toHaveCount(0);

  await sheet.dialog().getByRole('button', { name: 'Show context' }).click();
  await expect(context).toBeVisible();
  await expect(
    sheet.dialog().getByRole('button', { name: 'Hide context' }),
  ).toBeVisible();
  expect(await sheet.overflow()).toBeLessThanOrEqual(0);
});

test('on a phone a proposed choice still waits for Send', async () => {
  await sheet.open();
  await page.setViewportSize({ width: 390, height: 844 });

  await sheet.tab('B Grouped by bench').click();
  await sheet
    .frame()
    .getByRole('button', { name: 'Propose Grouped by bench' })
    .click();
  await expect(sheet.status()).toContainText(proposed);
  expect(await stack.received()).toEqual([]);

  await sheet.send().click();
  await expect(sheet.dialog()).toHaveCount(0, { timeout: 8000 });
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode}: the frame follows the theme, and desktop and 390px have no horizontal scroll and 44px targets`, async ({}, testInfo) => {
    await page.request.post(`${missionControl}/api/auth/appearance/update`, {
      data: look,
    });
    await sheet.open();
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      look.theme,
    );
    await expect(page.locator('html')).toHaveAttribute('data-mode', look.mode);
    await expect(sheet.frame().locator('html')).toHaveAttribute(
      'data-theme',
      look.theme,
    );
    await expect(sheet.frame().locator('html')).toHaveAttribute(
      'data-mode',
      look.mode,
    );
    await sheet.pick('Choose A').click();
    await ScreenShot.attachPart({
      part: sheet.dialog(),
      name: `${look.theme}-${look.mode}-desktop`,
      testInfo,
    });
    expect(await sheet.overflow()).toBeLessThanOrEqual(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      sheet.dialog().getByRole('button', { name: 'Show context' }),
    ).toBeVisible();
    expect(await sheet.overflow()).toBeLessThanOrEqual(0);
    const targets = sheet
      .dialog()
      .locator('button:not(:disabled), a[href], [role="tab"]');
    for (const height of await targets.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    )) {
      expect(height).toBeGreaterThanOrEqual(44);
    }
    await ScreenShot.attachPart({
      part: sheet.dialog(),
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
