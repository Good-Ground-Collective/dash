import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';

test.describe.configure({ mode: 'serial' });

const questionId = QuestionStudioDriver.QUESTION_ID;
const sheetName = 'Sheet: Which layout should the Benches page use?';
const open = { name: 'Open', exact: true } as const;

let page: Page;
let studio: QuestionStudioDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({ browser, baseURL, testInfo });
  page = studio.page;
});

test('Open on a desktop card goes to Studio on that question and artifact, with no sheet', async () => {
  await studio.stack.open('ok', 'studio');

  await studio.stack.dialog().getByRole('button', open).click();

  await expect(page).toHaveURL(
    new RegExp(
      `/questions/${questionId}\\?artifact=d0000000-0000-4000-8000-000000000041$`,
      'u',
    ),
  );
  await expect(studio.studio()).toBeVisible();
  await expect(page.getByRole('dialog', { name: sheetName })).toHaveCount(0);
  await expect(studio.stack.dialog()).toHaveCount(0);
});

test('Open at phone width keeps the full-screen sheet', async () => {
  await studio.stack.open('ok', 'studio');
  await page.setViewportSize({ width: 390, height: 844 });

  await studio.stack.dialog().getByRole('button', open).click();

  await expect(page.getByRole('dialog', { name: sheetName })).toBeVisible();
  await expect(page).toHaveURL(/\/$/u);
  await expect(studio.studio()).toHaveCount(0);
});

test('Back from Studio returns to the page the person came from with the question still open', async () => {
  await studio.stack.open('ok', 'studio');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();

  await studio.topBar().getByRole('link', { name: 'Needs you' }).click();

  await expect(page).toHaveURL(/\/$/u);
  await expect(studio.stack.dialog()).toBeVisible();
  await expect(studio.stack.dialog()).toContainText(
    'Which layout should the Benches page use?',
  );
});

test('after Send in Studio with nothing else waiting, the person lands on Home', async () => {
  await studio.stack.open('ok', 'studio');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();
  await studio.expectFrames();
  await studio
    .column('B')
    .getByRole('button', { name: /^Choose this/u })
    .click();

  await studio.send().click();

  await expect(page).toHaveURL(/\/$/u, { timeout: 8000 });
  await expect(studio.studio()).toHaveCount(0);
  await expect(studio.stack.dialog()).toHaveCount(0);
});

test('after Send in Studio with another question waiting, the question modal opens on it', async () => {
  await studio.open({ scenario: 'studio-then-plain' });
  await studio.expectFrames();
  await studio
    .column('B')
    .getByRole('button', { name: /^Choose this/u })
    .click();

  await studio.send().click();

  await expect(page).toHaveURL(/\/$/u, { timeout: 8000 });
  await expect(studio.stack.dialog()).toBeVisible();
  await expect(studio.stack.dialog()).not.toContainText(
    'Which layout should the Benches page use?',
  );
});
