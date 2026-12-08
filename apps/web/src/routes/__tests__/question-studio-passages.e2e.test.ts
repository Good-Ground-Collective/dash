import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

test.describe.configure({ mode: 'serial' });

const passage = 'so nobody is surprised on Monday';
const gone = 'a sentence an earlier version had';

let page: Page;
let studio: QuestionStudioDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({ browser, baseURL, testInfo });
  page = studio.page;
});

test('selecting text offers a comment on it, and the offer goes when the selection does', async () => {
  await studio.open({ scenario: 'studio-document' });
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();

  await studio.selectPassage({ selector: 'main p', text: passage });

  const bar = studio.selectionBar();
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-part="selection-quote"]')).toHaveText(
    `“${passage}”`,
  );
  await studio.documentFrame().locator('h1').click();
  await expect(bar).toHaveCount(0);
});

test('Comment on selection posts the version, variant, body and text anchor, and the passage is marked with its number', async () => {
  await studio.open({ scenario: 'studio-document' });
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();
  await studio.selectPassage({ selector: 'main p', text: passage });

  await studio
    .selectionBar()
    .getByRole('button', { name: 'Comment on selection' })
    .click();

  const composer = studio.composer();
  await expect(composer.locator('[data-part="comment-snippet"]')).toHaveText(
    `“${passage}”`,
  );
  await expect(composer).toContainText(
    'Goes to juniper with the passage and v3',
  );
  await composer.getByRole('textbox').fill('Say which Monday.');
  await composer.getByRole('button', { name: 'Comment' }).click();
  await expect(composer).toHaveCount(0);

  const posted = (await studio.posted()).at(-1);
  expect(posted).toMatchObject({
    version: 3,
    variantKey: 'reading',
    body: 'Say which Monday.',
    textAnchor: { quote: passage, sourceLines: { start: 3, end: 3 } },
  });
  expect(posted?.anchor).toBeUndefined();
  await expect(studio.documentPin(3)).toBeVisible();
  await expect(studio.thread(3)).toContainText('Say which Monday.');
  await expect(studio.thread(3)).toContainText(`“${passage}”`);
  await expect(studio.thread(3)).toContainText('Sent to juniper');
});

test('Escape closes the comment form and drops the selection', async () => {
  await studio.open({ scenario: 'studio-document' });
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();
  await studio.selectPassage({ selector: 'main p', text: passage });
  await studio
    .selectionBar()
    .getByRole('button', { name: 'Comment on selection' })
    .click();
  await expect(studio.composer()).toBeVisible();

  await page.keyboard.press('Escape');

  await expect(studio.composer()).toHaveCount(0);
  await expect(studio.selectionBar()).toHaveCount(0);
  expect(await studio.posted()).toHaveLength(0);
});

test('a comment from an earlier version re-attaches by its quote, and one whose quote is gone says Not attached', async () => {
  await studio.open({ scenario: 'studio-document' });
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();

  await studio.arrivePassage({ quote: passage, version: 2 });
  await studio.arrivePassage({ quote: gone, version: 2 });

  await expect(studio.thread(3)).toContainText('v2');
  await expect(studio.thread(3)).not.toContainText('Not attached');
  await expect(studio.documentPin(3)).toBeVisible();
  await expect(studio.thread(4)).toContainText('Not attached in v3');
  await expect(studio.thread(4)).toContainText(
    'Made on v2. That passage is not in v3 as it was written, so it is not marked.',
  );
  await expect(studio.documentPin(4)).toHaveCount(0);
});

test('clicking a mark brings its thread into view', async () => {
  await studio.open({ scenario: 'studio-document' });
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();
  await studio.arrivePassage({ quote: passage, version: 3 });
  await expect(studio.documentPin(3)).toBeVisible();

  await studio.documentPin(3).click();

  await expect(studio.thread(3)).toHaveAttribute('data-focused', 'true');
  await expect(studio.thread(3)).toBeInViewport();
});

test('an element comment is still posted with its element anchor and no text anchor', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();

  await studio.comment({
    key: 'A',
    selector: '#markup',
    body: 'Show this as text.',
  });

  const posted = (await studio.posted()).at(-1);
  expect(posted?.anchor).toMatchObject({ selector: '#markup' });
  expect(posted?.textAnchor).toBeUndefined();
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode}: the offer, the marked passage and its thread`, async ({}, testInfo) => {
    await page.request.post(
      `${studio.missionControl}/api/auth/appearance/update`,
      { data: look },
    );
    await studio.open({ scenario: 'studio-document' });
    await expect(
      studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
    ).toBeVisible();
    await studio.arrivePassage({ quote: passage, version: 3 });
    await expect(studio.documentPin(3)).toBeVisible();
    await studio.selectPassage({
      selector: 'main p',
      text: 'moves to the grouped layout',
    });
    await expect(studio.selectionBar()).toBeVisible();

    expect(await studio.overflow()).toBeLessThanOrEqual(0);
    await ScreenShot.attachPart({
      part: studio.studio(),
      name: `${look.theme}-${look.mode}-passage-desktop`,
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
