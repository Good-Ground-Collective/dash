import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

test.describe.configure({ mode: 'serial' });

const phone = { width: 390, height: 844 };
const passage = 'so nobody is surprised on Monday';

let page: Page;
let studio: QuestionStudioDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({
    browser,
    baseURL,
    testInfo,
    touch: true,
  });
  page = studio.page;
});

test('selecting text on the phone offers a comment along the bottom edge, clear of the selection handles', async () => {
  await studio.open({ scenario: 'studio-document', size: phone });
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();

  await studio.selectPassage({ selector: 'main p', text: passage });

  const bar = studio.selectionBar();
  await expect(bar).toBeVisible();
  const box = await bar.boundingBox();
  const frame = await page
    .locator('iframe[title="Rollout notes, Plan"]')
    .boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
    (frame?.y ?? 0) + (frame?.height ?? 0),
  );
  const button = await bar
    .getByRole('button', { name: 'Comment on selection' })
    .boundingBox();
  expect(button?.height).toBeGreaterThanOrEqual(44);
  expect(await studio.overflow()).toBeLessThanOrEqual(0);
});

test('Comment on selection opens a bottom-sheet form, and Comment posts the text anchor', async () => {
  await studio.open({ scenario: 'studio-document', size: phone });
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();
  await studio.selectPassage({ selector: 'main p', text: passage });

  await studio
    .selectionBar()
    .getByRole('button', { name: 'Comment on selection' })
    .tap();

  const composer = studio.phoneComposer();
  await expect(composer).toBeVisible();
  await expect(composer.locator('[data-part="comment-snippet"]')).toHaveText(
    `“${passage}”`,
  );
  expect(await studio.overflow()).toBeLessThanOrEqual(0);
  await composer.getByRole('textbox').fill('Say which Monday.');
  await composer.getByRole('button', { name: 'Comment' }).tap();

  await expect(studio.phoneComposer()).toHaveCount(0);
  expect((await studio.posted()).at(-1)).toMatchObject({
    version: 3,
    variantKey: 'reading',
    body: 'Say which Monday.',
    textAnchor: { quote: passage, sourceLines: { start: 3, end: 3 } },
  });
  await expect(studio.documentPin(3)).toBeVisible();
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode}: the offer fits a phone`, async ({}, testInfo) => {
    await page.request.post(
      `${studio.missionControl}/api/auth/appearance/update`,
      { data: look },
    );
    await studio.open({ scenario: 'studio-document', size: phone });
    await expect(
      studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
    ).toBeVisible();
    await studio.selectPassage({ selector: 'main p', text: passage });
    await expect(studio.selectionBar()).toBeVisible();

    expect(await studio.overflow()).toBeLessThanOrEqual(0);
    await ScreenShot.attachPart({
      part: studio.phoneSheet(),
      name: `${look.theme}-${look.mode}-passage-phone`,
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
