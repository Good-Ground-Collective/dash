import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { libraryArtifactIds } from './support/artifacts/artifact-library-samples.ts';
import { ChatImagesDriver } from './support/tasks/chat-images-driver.ts';
import { chatTaskId, chatThreadId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const viewports = [
  { name: 'desktop', width: 1280, height: 900 },
  { name: '390 px', width: 390, height: 800 },
];

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;
let chatImages: ChatImagesDriver;

/** An image file as the picker hands it over. */
class Pictures {
  static png(name: string) {
    return { name, mimeType: 'image/png', buffer: png };
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  chatImages = new ChatImagesDriver({ page, missionControl, briefing });
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/api/artifacts/__stub/library?name=few`,
  );
});

for (const viewport of viewports) {
  test(`at ${viewport.name} images attach, preview, come off and go with the message`, async () => {
    await page.setViewportSize(viewport);
    await chatImages.open();

    await expect(chatImages.picker()).toHaveAttribute(
      'accept',
      'image/png,image/jpeg,image/webp',
    );
    await chatImages
      .picker()
      .setInputFiles([Pictures.png('one.png'), Pictures.png('two.png')]);
    await expect(chatImages.previews()).toHaveCount(2);

    await page.getByRole('button', { name: 'Remove one.png' }).click();
    await expect(chatImages.previews()).toHaveCount(1);

    await page.getByLabel('Message').fill('What is wrong here?');
    await chatImages.send().click();

    const owner = page.locator('[data-part="chat-owner"]').last();
    await expect(owner).toContainText('What is wrong here?');
    await expect(owner.locator('img')).toHaveCount(1);
    await expect(chatImages.previews()).toHaveCount(0);
    const received = await chatImages.received();
    expect(received.uploaded).toHaveLength(1);
    expect(received.sentImages).toEqual([received.uploaded]);
    expect(await chatImages.overflow()).toBeLessThanOrEqual(0);
  });
}

test('a picture pasted into the box is attached', async () => {
  await chatImages.open();

  await chatImages.paste({ name: 'pasted.png', bytes: png });

  await expect(chatImages.previews()).toHaveCount(1);
});

test('a paste holding text as well as a picture keeps the text', async () => {
  await chatImages.open();

  const textKept = await chatImages.paste({
    name: 'both.png',
    bytes: png,
    text: 'the trace',
  });

  expect(textKept).toBe(true);
  await expect(chatImages.previews()).toHaveCount(1);
});

test('a fifth image, another type and a file over 5 MB are refused before anything uploads', async () => {
  await chatImages.open();

  await chatImages
    .picker()
    .setInputFiles(
      ['a', 'b', 'c', 'd', 'e'].map((name) => Pictures.png(`${name}.png`)),
    );
  await expect(chatImages.previews()).toHaveCount(4);
  await expect(chatImages.refusal()).toContainText('up to 4 images');

  await page.getByRole('button', { name: 'Remove a.png' }).click();
  await chatImages.picker().setInputFiles({
    name: 'clip.gif',
    mimeType: 'image/gif',
    buffer: png,
  });
  await expect(chatImages.refusal()).toContainText('isn’t a PNG, JPEG or WebP');

  await chatImages.picker().setInputFiles({
    name: 'huge.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(chatImages.refusal()).toContainText('huge.png is over 5 MB');
  await expect(chatImages.previews()).toHaveCount(3);
  expect((await chatImages.received()).uploaded).toEqual([]);
});

test('an image Mission Control refuses leaves the message unsent with the reason', async () => {
  await chatImages.open();
  await chatImages.control('refuse-upload');

  await chatImages.picker().setInputFiles(Pictures.png('one.png'));
  await page.getByLabel('Message').fill('Look at this');
  await chatImages.send().click();

  await expect(page.getByRole('alert')).toContainText(
    'The image is over 5 MiB',
  );
  await expect(page.getByLabel('Message')).toHaveValue('Look at this');
  await expect(chatImages.previews()).toHaveCount(1);
  expect((await chatImages.received()).sent).toEqual([]);
});

test('the attach control is not shown when Mission Control has nowhere to keep images', async () => {
  await chatImages.control('start');
  await chatImages.control('images?on=0');
  await page.goto(`/tasks/${chatThreadId}`);
  await briefing.listening();

  await expect(page.getByLabel('Message')).toBeVisible();
  await expect(chatImages.picker()).toHaveCount(0);
});

for (const viewport of viewports) {
  test(`at ${viewport.name} the chat’s own artifacts show as cards that open the artifact`, async () => {
    await page.setViewportSize(viewport);
    await chatImages.publishedArtifacts();
    await chatImages.open();

    const cards = page.locator('[data-part="chat-artifacts"] [data-artifact]');
    await expect(cards).toHaveCount(4);
    expect(await chatImages.overflow()).toBeLessThanOrEqual(0);
    await expect(
      page.locator(`[data-artifact="${libraryArtifactIds.notes}"] a`),
    ).toHaveAttribute('href', /^\/questions\//u);

    await page
      .locator(`[data-artifact="${libraryArtifactIds.settings}"] a`)
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/artifacts/${libraryArtifactIds.settings}`, 'u'),
    );
  });
}

test('at 390 px a card whose question shows it opens the artifact in the sheet, in place', async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  await chatImages.publishedArtifacts();
  await chatImages.open();

  await page
    .locator(`[data-artifact="${libraryArtifactIds.mockups}"] a`)
    .click();

  await expect(
    page.getByRole('dialog', {
      name: 'Sheet: Which layout should the Benches page use?',
    }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/tasks/${chatThreadId}`, 'u'));
});

test('at 390 px a card follows its question as it is asked and then answered', async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  await chatImages.publishedArtifacts();
  await chatImages.library({ asked: false });
  await chatImages.open();
  const card = page.locator(
    `[data-artifact="${libraryArtifactIds.mockups}"] a`,
  );
  const artifactPage = `/artifacts/${libraryArtifactIds.mockups}`;
  await expect(card).toHaveAttribute('href', artifactPage);

  await chatImages.library({ asked: true });
  await chatImages.control('ask');
  await expect(card).toHaveAttribute('href', /^\/questions\//u);
  await card.click();
  await expect(
    page.getByRole('dialog', {
      name: 'Sheet: Which layout should the Benches page use?',
    }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await chatImages.library({ asked: false });
  await chatImages.control('ask?answered=1');
  await expect(card).toHaveAttribute('href', artifactPage);
  await card.click();
  await expect(page).toHaveURL(new RegExp(artifactPage, 'u'));
});

test('while images are on their way Send waits, and one added then stays', async () => {
  await chatImages.open();
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route('**/api/tasks/*/images/*', async (route) => {
    await promise;
    await route.continue();
  });
  await chatImages.picker().setInputFiles(Pictures.png('one.png'));
  await page.getByLabel('Message').fill('First');
  await chatImages.send().click();

  await page.getByLabel('Message').fill('Second');
  await expect(chatImages.send()).toBeDisabled();
  await chatImages.picker().setInputFiles(Pictures.png('two.png'));
  resolve();

  await expect(chatImages.send()).toBeEnabled();
  await expect(chatImages.previews()).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Remove two.png' }),
  ).toBeVisible();
  await page.unroute('**/api/tasks/*/images/*');
});

test('a chat whose agent published nothing shows no cards', async () => {
  await page.request.post(
    `${missionControl}/api/artifacts/__stub/library?name=none&task=${chatTaskId}`,
  );
  await chatImages.open();

  await expect(page.locator('[data-part="chat-artifacts"]')).toHaveCount(0);
});

test('the images of a stored message are drawn again after a reload', async () => {
  await chatImages.open();
  await chatImages.picker().setInputFiles(Pictures.png('one.png'));
  await page.getByLabel('Message').fill('Keep this');
  await chatImages.send().click();
  const stored = page.locator(
    '[data-part="chat-owner"][data-pending="false"]',
    {
      hasText: 'Keep this',
    },
  );
  await expect(stored.locator('img')).toHaveCount(1);

  await page.reload();
  await briefing.listening();

  const picture = page
    .locator('[data-part="chat-owner"]')
    .filter({ hasText: 'Keep this' })
    .locator('img');
  await expect(picture).toHaveCount(1);
  await expect(picture).toHaveAttribute(
    'src',
    new RegExp(
      `${missionControl}/api/tasks/${chatTaskId}/images/[0-9a-f]{64}$`,
      'u',
    ),
  );
  await expect
    .poll(() =>
      picture.evaluate(
        (img) => img instanceof HTMLImageElement && img.naturalWidth,
      ),
    )
    .toBeGreaterThan(0);
});

test('a stored message holding the same image twice draws both, before and after a reload', async () => {
  await chatImages.open();
  await chatImages
    .picker()
    .setInputFiles([Pictures.png('one.png'), Pictures.png('again.png')]);
  await page.getByLabel('Message').fill('Same twice');
  await chatImages.send().click();
  const stored = page.locator(
    '[data-part="chat-owner"][data-pending="false"]',
    {
      hasText: 'Same twice',
    },
  );
  await expect(stored.locator('img')).toHaveCount(2);
  const received = await chatImages.received();
  expect(received.sentImages.at(-1)).toHaveLength(2);
  expect(new Set(received.sentImages.at(-1)).size).toBe(1);

  await page.reload();
  await briefing.listening();

  await expect(page.locator('[data-part="task-chat"]')).toBeVisible();
  await expect(chatImages.send()).toBeVisible();
  await expect(
    page
      .locator('[data-part="chat-owner"]', { hasText: 'Same twice' })
      .locator('img'),
  ).toHaveCount(2);
});
