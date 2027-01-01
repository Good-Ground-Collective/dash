import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';

test.describe.configure({ mode: 'serial' });

let page: Page;
let studio: QuestionStudioDriver;
let logged: string[];
let uncaught: string[];

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({ browser, baseURL, testInfo });
  page = studio.page;
  page.on('console', (message) => logged.push(message.text()));
  page.on('pageerror', (error) => uncaught.push(error.message));
});

test.beforeEach(() => {
  logged = [];
  uncaught = [];
});

test('a variant with no frame address gets a line in place of its frame, and the other still shows', async () => {
  await studio.open({ scenario: 'studio-blank-variant' });

  await studio.expectFrames();
  const broken = studio.studio().locator('[data-variant=""]');
  await expect(broken).toContainText("This preview can't be shown.");
  await expect(broken.locator('iframe')).toHaveCount(0);
  await expect(studio.rail()).toContainText(
    'Two mockups for the sessions list',
  );
  expect(uncaught).toEqual([]);
});

test('the console names the invalid field and its value once, however often the frame is redrawn', async () => {
  await studio.open({ scenario: 'studio-blank-variant' });
  await studio.expectFrames();

  for (const name of ['Wide', 'Compact']) {
    await studio.topBar().getByRole('button', { name, exact: true }).click();
    await studio.expectFrames();
  }

  expect(logged.filter((line) => line.includes('Artifact frame'))).toEqual([
    'Artifact frame address not built. Invalid: variantKey = ""',
  ]);
});

test('the question can still be answered', async () => {
  await studio.open({ scenario: 'studio-blank-variant' });
  await studio.expectFrames();

  await studio.option(/Dense table/u).click();
  await studio.send().click();

  await expect(studio.rail()).toContainText('Sent to juniper. It resumes now.');
  const [sent] = await studio.stack.received();
  expect(sent?.body.answers).toEqual([{ selected: ['Dense table'] }]);
});
