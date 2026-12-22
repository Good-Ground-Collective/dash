import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ChatImagesDriver } from './support/tasks/chat-images-driver.ts';
import { ChatPictures } from './support/tasks/chat-pictures.ts';
import { chatTaskId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;
let chatImages: ChatImagesDriver;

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
  await chatImages.signedInAtDesktop();
});

test('an image Mission Control refuses leaves the message unsent with the reason', async () => {
  await chatImages.open();
  await chatImages.control('refuse-upload');

  await chatImages.picker().setInputFiles(ChatPictures.png('one.png'));
  await page.getByLabel('Message').fill('Look at this');
  await chatImages.send().click();

  await expect(page.getByRole('alert')).toContainText(
    'The image is over 5 MiB',
  );
  await expect(page.getByLabel('Message')).toHaveValue('Look at this');
  await expect(chatImages.previews()).toHaveCount(1);
  expect((await chatImages.received()).sent).toEqual([]);
});

test('while images are on their way Send waits, and one added then stays', async () => {
  await chatImages.open();
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route('**/api/tasks/*/images/*', async (route) => {
    await promise;
    await route.continue();
  });
  await chatImages.picker().setInputFiles(ChatPictures.png('one.png'));
  await page.getByLabel('Message').fill('First');
  await chatImages.send().click();

  await page.getByLabel('Message').fill('Second');
  await expect(chatImages.send()).toBeDisabled();
  await chatImages.picker().setInputFiles(ChatPictures.png('two.png'));
  resolve();

  await expect(chatImages.send()).toBeEnabled();
  await expect(chatImages.previews()).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Remove two.png' }),
  ).toBeVisible();
  await page.unroute('**/api/tasks/*/images/*');
});

test('an upload that fails leaves both the unsent message and what was typed meanwhile in the box', async () => {
  await chatImages.open();
  await chatImages.control('refuse-upload');
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route('**/api/tasks/*/images/*', async (route) => {
    await promise;
    await route.continue();
  });
  await chatImages.picker().setInputFiles(ChatPictures.png('one.png'));
  await page.getByLabel('Message').fill('First');
  await chatImages.send().click();

  await page.getByLabel('Message').fill('Second');
  resolve();

  await expect(page.getByRole('alert')).toContainText(
    'The image is over 5 MiB',
  );
  await expect(page.getByLabel('Message')).toHaveValue('First\nSecond');
  await expect(chatImages.previews()).toHaveCount(1);
  expect((await chatImages.received()).sent).toEqual([]);
  await page.unroute('**/api/tasks/*/images/*');
});

test('the images of a stored message are drawn again after a reload', async () => {
  await chatImages.open();
  await chatImages.picker().setInputFiles(ChatPictures.png('one.png'));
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
    .setInputFiles([
      ChatPictures.png('one.png'),
      ChatPictures.png('again.png'),
    ]);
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
