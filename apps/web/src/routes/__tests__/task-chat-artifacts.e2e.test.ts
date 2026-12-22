import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { libraryArtifactIds } from './support/artifacts/artifact-library-samples.ts';
import { ChatImagesDriver } from './support/tasks/chat-images-driver.ts';
import { chatTaskId, chatThreadId } from './support/tasks/stub-task-chat.ts';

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
  test(`at ${viewport.name} the chat’s own artifacts show as cards that open the artifact`, async () => {
    await page.setViewportSize(viewport);
    await chatImages.publishedArtifacts();
    await chatImages.open();

    const cards = page.locator('[data-part="chat-artifact"]');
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

for (const viewport of viewports) {
  test(`at ${viewport.name} a card sits between the lines it was published between`, async () => {
    await page.setViewportSize(viewport);
    await chatImages.publishedArtifacts();
    await chatImages.library({
      asked: true,
      mockupsAt: '2026-12-06T09:02:30Z',
    });
    await chatImages.open();
    const transcript = page.getByRole('list', { name: 'Transcript' });
    const inPlace = transcript.locator(
      `:scope > [data-part="chat-agent"] + [data-artifact="${libraryArtifactIds.mockups}"] + [data-part="chat-tool"]`,
    );
    await expect(inPlace).toHaveCount(1);

    await chatImages.control('says?text=It+reads+row+by+row.');

    await expect(transcript).toContainText('It reads row by row.');
    await expect(inPlace).toHaveCount(1);
    expect(await chatImages.overflow()).toBeLessThanOrEqual(0);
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

test('a chat whose agent published nothing shows no cards', async () => {
  await page.request.post(
    `${missionControl}/api/artifacts/__stub/library?name=none&task=${chatTaskId}`,
  );
  await chatImages.open();

  await expect(page.locator('[data-part="chat-artifact"]')).toHaveCount(0);
});
