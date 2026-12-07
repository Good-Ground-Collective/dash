import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

test.describe.configure({ mode: 'serial' });

const phone = { width: 390, height: 844 };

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

test('Comment… turns on tap-to-select with its status bar, and tapping it again stops', async () => {
  await studio.open({ size: phone });
  await expect(studio.phoneSheet()).toBeVisible();

  await studio.phoneCommentToggle().tap();

  await expect(studio.phoneCommentToggle()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    studio.phoneSheet().locator('[data-part="picker-bar"]'),
  ).toHaveText('Tap an element to comment. Tap Comment again to stop.');
  await expect(
    studio.phoneSheet().getByRole('button', { name: 'Done' }),
  ).toHaveCount(0);
  await studio.phoneCommentToggle().tap();
  await expect(
    studio.phoneSheet().locator('[data-part="picker-bar"]'),
  ).toHaveCount(0);
});

test('a tap opens a bottom-sheet composer with the snippet as text, and Comment posts it', async () => {
  await studio.open({ size: phone });
  await studio.phoneCommentToggle().tap();

  await page.frameLocator('iframe').locator('#markup').tap();

  const composer = studio.phoneComposer();
  await expect(composer).toBeVisible();
  const box = await composer.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(phone.height, 0);
  await expect(composer).toContainText('Comment on ');
  await expect(composer.locator('[data-part="comment-snippet"]')).toHaveText(
    '“<img src=x onerror=alert(1)> Total”',
  );
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  await expect(composer).toContainText(
    'Goes to juniper with the element and v3',
  );
  expect(await studio.overflow()).toBeLessThanOrEqual(0);
  for (const height of await composer
    .locator('button, textarea')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    )) {
    expect(height).toBeGreaterThanOrEqual(44);
  }

  await composer.getByRole('textbox').fill('Show it as text.');
  await composer.getByRole('button', { name: 'Comment' }).tap();

  await expect(studio.phoneComposer()).toHaveCount(0);
  const posted = (await studio.posted()).at(-1);
  expect(posted).toMatchObject({
    version: 3,
    body: 'Show it as text.',
    anchor: { selector: '#markup' },
  });
  await expect(studio.phonePin(3)).toBeVisible();
});

test('the composer of a single variant is titled by the bare variant label', async () => {
  await studio.open({ scenario: 'studio-single', size: phone });
  await studio.phoneCommentToggle().tap();

  await page.frameLocator('iframe').locator('#markup').tap();

  const composer = studio.phoneComposer();
  await expect(composer).toBeVisible();
  await expect(
    page.getByRole('dialog', { name: 'Comment on Dense table' }),
  ).toBeVisible();
  await expect(composer).not.toContainText('A · ');
});

test('Cancel closes the composer and keeps tap-to-select on', async () => {
  await studio.open({ size: phone });
  await studio.phoneCommentToggle().tap();
  await page.frameLocator('iframe').locator('#markup').tap();

  await studio.phoneComposer().getByRole('button', { name: 'Cancel' }).tap();

  await expect(studio.phoneComposer()).toHaveCount(0);
  await expect(studio.phoneCommentToggle()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('a failed comment does not carry into the composer of the next tap', async () => {
  await studio.open({ size: phone });
  await studio.phoneCommentToggle().tap();
  await studio.post('artifacts/__stub/fail');
  await page.frameLocator('iframe').locator('#markup').tap();
  const composer = studio.phoneComposer();
  await composer.getByRole('textbox').fill('Will fail.');
  await composer.getByRole('button', { name: 'Comment' }).tap();
  await expect(composer.getByRole('alert')).toBeVisible();

  await composer.getByRole('button', { name: 'Cancel' }).tap();
  await page.frameLocator('iframe').locator('#markup').tap();

  await expect(studio.phoneComposer()).toBeVisible();
  await expect(studio.phoneComposer().getByRole('alert')).toHaveCount(0);
});

test('a comment made on the phone shows live in Studio with its pin', async () => {
  await studio.open({ size: phone });
  await studio.phoneCommentToggle().tap();
  await page.frameLocator('iframe').locator('#markup').tap();
  await studio.phoneComposer().getByRole('textbox').fill('Seen in Studio too.');
  await studio.phoneComposer().getByRole('button', { name: 'Comment' }).tap();
  await expect(studio.phoneComposer()).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });

  await expect(studio.studio()).toBeVisible();
  await expect(studio.rail()).toContainText('Seen in Studio too.');
  const variantKey = (await studio.posted()).at(-1)?.variantKey;
  await expect(studio.pin(variantKey === 'A' ? 'A' : 'B', 3)).toBeVisible();
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode}: the phone composer has no horizontal scroll`, async ({}, testInfo) => {
    await page.request.post(
      `${studio.missionControl}/api/auth/appearance/update`,
      { data: look },
    );
    await studio.open({ size: phone });
    await studio.phoneCommentToggle().tap();
    await page.frameLocator('iframe').locator('#markup').tap();
    await expect(studio.phoneComposer()).toBeVisible();

    expect(await studio.overflow()).toBeLessThanOrEqual(0);
    await ScreenShot.attach({
      page,
      name: `${look.theme}-${look.mode}-comment-390`,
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
