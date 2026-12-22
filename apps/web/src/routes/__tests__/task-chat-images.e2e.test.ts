import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ChatImagesDriver } from './support/tasks/chat-images-driver.ts';
import { ChatPictures } from './support/tasks/chat-pictures.ts';
import { chatThreadId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const viewports = [
  { name: 'desktop', width: 1280, height: 900 },
  { name: '390 px', width: 390, height: 800 },
];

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
      .setInputFiles([
        ChatPictures.png('one.png'),
        ChatPictures.png('two.png'),
      ]);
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

  await chatImages.paste({ name: 'pasted.png', bytes: ChatPictures.BYTES });

  await expect(chatImages.previews()).toHaveCount(1);
});

test('a paste holding text as well as a picture keeps the text', async () => {
  await chatImages.open();

  const textKept = await chatImages.paste({
    name: 'both.png',
    bytes: ChatPictures.BYTES,
    text: 'the trace',
  });

  expect(textKept).toBe(true);
  await expect(chatImages.previews()).toHaveCount(1);
});

test('a pasted file that is no image is refused by name and nothing uploads', async () => {
  await chatImages.open();

  await chatImages.paste({
    name: 'report.pdf',
    bytes: ChatPictures.BYTES,
    type: 'application/pdf',
  });

  await expect(chatImages.refusal()).toContainText(
    'report.pdf isn’t a PNG, JPEG or WebP',
  );
  await expect(chatImages.previews()).toHaveCount(0);
  expect((await chatImages.received()).uploaded).toEqual([]);
});

test('a fifth image, another type and a file over 5 MB are refused before anything uploads', async () => {
  await chatImages.open();

  await chatImages
    .picker()
    .setInputFiles(
      ['a', 'b', 'c', 'd', 'e'].map((name) => ChatPictures.png(`${name}.png`)),
    );
  await expect(chatImages.previews()).toHaveCount(4);
  await expect(chatImages.refusal()).toContainText('up to 4 images');

  await page.getByRole('button', { name: 'Remove a.png' }).click();
  await chatImages.picker().setInputFiles({
    name: 'clip.gif',
    mimeType: 'image/gif',
    buffer: ChatPictures.BYTES,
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

test('the attach control is not shown when Mission Control has nowhere to keep images', async () => {
  await chatImages.control('start');
  await chatImages.control('images?on=0');
  await page.goto(`/tasks/${chatThreadId}`);
  await briefing.listening();

  await expect(page.getByLabel('Message')).toBeVisible();
  await expect(chatImages.picker()).toHaveCount(0);
});

test('a message goes without the picked images once Mission Control can’t take them', async () => {
  await chatImages.open();
  await chatImages.picker().setInputFiles(ChatPictures.png('held.png'));
  await expect(chatImages.previews()).toHaveCount(1);

  await chatImages.control('images?on=0');
  await chatImages.control('state?state=running');
  await expect(chatImages.picker()).toHaveCount(0);
  await page.getByLabel('Message').fill('Just the words');
  await chatImages.send().click();

  await expect(page.locator('[data-part="chat-owner"]').last()).toContainText(
    'Just the words',
  );
  const received = await chatImages.received();
  expect(received.uploaded).toEqual([]);
  expect(received.sentImages).toEqual([[]]);
});
