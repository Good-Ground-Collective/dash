import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';

test.describe.configure({ mode: 'serial' });

const questionId = QuestionStudioDriver.QUESTION_ID;
const sheetName = 'Sheet: Which layout should the Benches page use?';
const nextQuestionId = 'c0000000-0000-4000-8000-000000000032';
const nextArtifactId = 'd0000000-0000-4000-8000-000000000031';
const answeredUrl = new RegExp(`/questions/${questionId}(\\?|$)`, 'u');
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

  await studio
    .topBar()
    .getByRole('link', { name: 'Back', exact: true })
    .click();

  await expect(page).toHaveURL(/\/$/u);
  await expect(studio.stack.dialog()).toBeVisible();
  await expect(studio.stack.dialog()).toContainText(
    'Which layout should the Benches page use?',
  );
});

test('after Send in Studio with nothing else waiting, the person lands on Home', async () => {
  await page.goto('/objectives');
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

  await page.goBack();
  await expect(page).not.toHaveURL(answeredUrl);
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

  await page.goBack();
  await expect(page).not.toHaveURL(answeredUrl);
  await expect(
    page.getByText('Which layout should the Benches page use?'),
  ).toHaveCount(0);
});

test('after Send in Studio with another artifact question waiting, Studio opens on it', async () => {
  await studio.open({ scenario: 'studio-then-mockups' });
  await studio.expectFrames();
  await studio
    .column('B')
    .getByRole('button', { name: /^Choose this/u })
    .click();

  await studio.send().click();

  await expect(page).toHaveURL(
    new RegExp(
      `/questions/${nextQuestionId}\\?artifact=${nextArtifactId}$`,
      'u',
    ),
    { timeout: 8000 },
  );
  await expect(studio.studio()).toBeVisible();
  await expect(
    studio.topBar().locator('[data-part="studio-byline"]'),
  ).toContainText('kestrel');

  await page.goBack();
  await expect(page).not.toHaveURL(answeredUrl);
  await expect(studio.studio()).toHaveCount(0);
});

test('Later in a Studio opened from the stack goes back without reopening the question', async () => {
  await studio.stack.open('ok', 'studio');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();

  await studio.later().click();

  await expect(page).toHaveURL(/\/$/u);
  await expect(studio.studio()).toHaveCount(0);
  await expect(studio.stack.dialog()).toHaveCount(0);
});

test('a top-nav link from a Studio opened from the stack does not open the question modal', async () => {
  await studio.stack.open('ok', 'studio');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();
  await page.setViewportSize({ width: 960, height: 800 });

  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Objectives' })
    .click();

  await expect(page).toHaveURL(/\/objectives/u);
  await expect(studio.stack.dialog()).toHaveCount(0);
});

test('the Dash link in a Studio opened from the stack on Home does not open the question modal', async () => {
  await studio.stack.open('ok', 'studio');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();

  await studio
    .topBar()
    .getByRole('link', { name: 'Dash', exact: true })
    .click();

  await expect(page).toHaveURL(/\/$/u);
  await expect(studio.studio()).toHaveCount(0);
  await expect(studio.stack.dialog()).toHaveCount(0);
});

test('Back during the pause after Send does not reopen the answered question', async () => {
  await studio.stack.open('ok', 'studio');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();
  await studio.expectFrames();
  await studio
    .column('B')
    .getByRole('button', { name: /^Choose this/u })
    .click();
  await studio.send().click();

  await studio
    .topBar()
    .getByRole('link', { name: 'Back', exact: true })
    .click();

  await expect(page).toHaveURL(/\/$/u);
  await page.waitForTimeout(2500);
  await expect(studio.stack.dialog()).toHaveCount(0);
});

test('Back after the agent closed the question from elsewhere does not reopen it', async () => {
  await studio.stack.open('ok', 'studio');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();
  await studio.stack.post(
    `close?question=${questionId}&outcome=withdrawn&answeredIn=none&reason=agent`,
  );
  await expect(studio.send()).toHaveCount(0);

  await studio
    .topBar()
    .getByRole('link', { name: 'Back', exact: true })
    .click();

  await expect(page).toHaveURL(/\/$/u);
  await expect(studio.stack.dialog()).toHaveCount(0);
});

for (const [name, scenario] of [
  ['nothing else is waiting', 'studio'],
  ['another question is waiting', 'studio-then-plain'],
] as const) {
  test(`one Back after the move-on from a Studio opened on Home lands before Home when ${name}`, async () => {
    await page.goto('/objectives');
    await studio.stack.open('ok', scenario);
    await studio.stack.dialog().getByRole('button', open).click();
    await expect(studio.studio()).toBeVisible();
    await studio.expectFrames();
    await studio
      .column('B')
      .getByRole('button', { name: /^Choose this/u })
      .click();
    await studio.send().click();

    await expect(page).toHaveURL(/\/$/u, { timeout: 8000 });
    if (scenario === 'studio-then-plain') {
      await expect(studio.stack.dialog()).toBeVisible();
      await expect(studio.stack.dialog()).not.toContainText(
        'Which layout should the Benches page use?',
      );
    } else {
      await expect(studio.stack.dialog()).toHaveCount(0);
    }

    await page.goBack();
    await expect(page).toHaveURL(/\/objectives$/u);
    await expect(page).not.toHaveURL(answeredUrl);
  });
}

test('Studio to Studio then Send leaves one Home entry in history', async () => {
  await page.goto('/objectives');
  await studio.stack.open('ok', 'studio-then-mockups');
  await studio.stack.dialog().getByRole('button', open).click();
  await expect(studio.studio()).toBeVisible();
  await studio.expectFrames();
  await studio
    .column('B')
    .getByRole('button', { name: /^Choose this/u })
    .click();
  await studio.send().click();
  await expect(page).toHaveURL(
    new RegExp(
      `/questions/${nextQuestionId}\\?artifact=${nextArtifactId}$`,
      'u',
    ),
    { timeout: 8000 },
  );
  await expect(studio.studio()).toBeVisible();
  await studio
    .column('B')
    .getByRole('button', { name: /^Choose this/u })
    .click();

  await studio.send().click();

  await expect(page).toHaveURL(/\/$/u, { timeout: 8000 });
  await expect(studio.studio()).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/objectives$/u);
});

test('Forward to the answered question after the step back to Home shows the Answered state', async () => {
  await page.goto('/objectives');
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

  await page.goForward();

  await expect(page).toHaveURL(answeredUrl);
  await expect(studio.studio()).toHaveCount(0);
  const answered = page.locator('[data-part="studio-answered"]');
  await expect(answered).toContainText('Answered');
  await expect(answered).toContainText('You');
  await expect(answered).toContainText('Grouped by bench');
  await expect(
    answered.getByRole('link', { name: 'Go to Home' }),
  ).toBeVisible();
});
