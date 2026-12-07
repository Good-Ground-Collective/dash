import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';

test.describe.configure({ mode: 'serial' });

const questionId = QuestionStudioDriver.QUESTION_ID;
const ids = QuestionStudioDriver.VERSION_IDS;
const proposed =
  'Picked inside the artifact. Nothing goes to juniper until you press Send.';

let page: Page;
let studio: QuestionStudioDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({ browser, baseURL, testInfo });
  page = studio.page;
});

test('the rail has the context, the options as large buttons, the comments and a general note', async () => {
  await studio.open();
  await studio.expectFrames();

  const rail = studio.rail();
  await expect(rail).toContainText('Two mockups for the sessions list');
  const dense = studio.option(/Dense table/u);
  await expect(dense).toContainText('1');
  expect((await dense.boundingBox())?.height).toBeGreaterThanOrEqual(56);
  await expect(studio.option(/Grouped by bench/u)).toContainText('2');
  await expect(
    rail.getByRole('heading', { name: 'Comments · 2' }),
  ).toBeVisible();
  const threads = rail.locator('[data-part="studio-threads"] > li');
  await expect(threads).toHaveCount(2);
  await expect(threads.first()).toContainText('juniper made v3');
  await expect(threads.first()).toContainText('“Tool”');
  await expect(threads.last()).toContainText('Sent to juniper');
  await expect(studio.later()).toBeVisible();
  await expect(studio.send()).toBeDisabled();
});

test('the keys 1 to 4 pick an option when focus is outside the frames', async () => {
  await studio.open();
  await studio.expectFrames();

  await studio.topBar().getByRole('link', { name: 'Needs you' }).focus();
  await page.keyboard.press('2');
  await expect(studio.option(/Grouped by bench/u)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('1');
  await expect(studio.option(/Dense table/u)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('a general note posts with no anchor and says Sent to the agent', async () => {
  await studio.open();
  await studio.expectFrames();
  const rail = studio.rail();

  await rail.getByLabel('General note for juniper').fill('Add a bench filter.');
  await rail.getByRole('button', { name: 'Send note' }).click();

  await expect(rail.locator('[data-part="studio-note"]')).toContainText(
    'Sent to juniper',
  );
  await expect(rail.getByLabel('General note for juniper')).toHaveValue('');
  await expect(
    rail.getByRole('heading', { name: 'Comments · 3' }),
  ).toBeVisible();
  await expect(rail.locator('[data-part="studio-threads"]')).toContainText(
    'Add a bench filter.',
  );
  expect(await studio.posted()).toEqual([
    {
      artifactId: 'd0000000-0000-4000-8000-000000000041',
      version: 3,
      body: 'Add a bench filter.',
    },
  ]);
});

test('a note edited while it is posting keeps the new text and sends the old', async () => {
  await studio.open();
  await studio.expectFrames();
  const rail = studio.rail();
  const field = rail.getByLabel('General note for juniper');
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/artifacts/*/comments', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    await held;
    await route.fallback();
  });

  await field.fill('Add a bench filter.');
  await rail.getByRole('button', { name: 'Send note' }).click();
  await field.fill('Add a bench filter. And a legend.');
  release();

  await expect(rail.locator('[data-part="studio-note"]')).toContainText(
    'Sent to juniper',
  );
  await expect(field).toHaveValue('Add a bench filter. And a legend.');
  expect((await studio.posted()).map(({ body }) => body)).toEqual([
    'Add a bench filter.',
  ]);
  await page.unroute('**/api/artifacts/*/comments');
});

test('a refused note says so and keeps what was typed', async () => {
  await studio.open();
  await studio.expectFrames();
  const rail = studio.rail();
  await studio.post('artifacts/__stub/fail');

  await rail.getByLabel('General note for juniper').fill('Add a bench filter.');
  await rail.getByRole('button', { name: 'Send note' }).click();

  await expect(rail.getByRole('alert')).toHaveText(
    'The note could not be sent. Try again.',
  );
  await expect(rail.getByLabel('General note for juniper')).toHaveValue(
    'Add a bench filter.',
  );
});

test('a comment from elsewhere joins the rail live and keeps the draft and the view', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.option(/Grouped by bench/u).click();
  await studio
    .topBar()
    .getByRole('button', { name: 'B only', exact: true })
    .click();

  await studio.post(
    'artifacts/__stub/arrive?body=Keep%20the%20header%20sticky',
  );

  await expect(
    studio.rail().getByRole('heading', { name: 'Comments · 3' }),
  ).toBeVisible();
  await expect(studio.rail()).toContainText('Keep the header sticky');
  await expect(studio.option(/Grouped by bench/u)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(studio.column('A')).toHaveCount(0);
});

test('a new version reloads the frames in place, keeping the draft and the view', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.option(/Grouped by bench/u).click();
  await studio
    .topBar()
    .getByRole('button', { name: 'B only', exact: true })
    .click();
  await expect(studio.iframe('B')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v3}/B\\?`, 'u'),
  );

  await studio.stack.post('open?item=ask-studio-revised');

  await expect(studio.iframe('B')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v4}/B\\?`, 'u'),
  );
  await expect(page.locator('[data-part="studio-updated"]')).toHaveText(
    'Updated to v4',
  );
  await expect(
    studio.topBar().getByRole('button', { name: 'v4 of 4', exact: true }),
  ).toBeVisible();
  await expect(studio.option(/Grouped by bench/u)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(studio.column('A')).toHaveCount(0);

  await studio
    .topBar()
    .getByRole('button', { name: 'v4 of 4', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'v1', exact: true }).click();
  await expect(page.locator('[data-part="studio-updated"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Back to v4' }).click();
  await expect(page.locator('[data-part="studio-updated"]')).toHaveCount(0);
});

test('a new version that arrives while an earlier one is shown does not say Updated', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio
    .topBar()
    .getByRole('button', { name: 'v3 of 3', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'v1', exact: true }).click();
  await expect(studio.iframe('B')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v1}/B\\?`, 'u'),
  );

  await studio.stack.post('open?item=ask-studio-revised');

  await expect(page.getByText('Viewing v1 of 4')).toBeVisible();
  await expect(studio.iframe('B')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v1}/B\\?`, 'u'),
  );
  await expect(page.locator('[data-part="studio-updated"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Back to v4' }).click();
  await expect(studio.iframe('B')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v4}/B\\?`, 'u'),
  );
  await expect(page.locator('[data-part="studio-updated"]')).toHaveCount(0);
});

test('a proposal from inside a frame selects the option and sends nothing until Send', async () => {
  await studio.open();
  await studio.expectFrames();

  await studio
    .frame('B')
    .getByRole('button', { name: 'Propose Grouped by bench' })
    .click();

  await expect(studio.status()).toHaveText(proposed);
  await expect(studio.option(/Grouped by bench/u)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await studio.stack.received()).toEqual([]);
});

test('Choose this proposes the variant the same way, and a pick in the rail clears the line', async () => {
  await studio.open();
  await studio.expectFrames();

  await studio
    .column('A')
    .getByRole('button', { name: /^Choose this/u })
    .click();

  await expect(studio.status()).toHaveText(proposed);
  await expect(studio.option(/Dense table/u)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await studio.stack.received()).toEqual([]);

  await studio.option(/Grouped by bench/u).click();
  await expect(studio.status()).toHaveCount(0);
});

test('Send answers the question, whatever version is shown, and the rail says it was sent', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio
    .topBar()
    .getByRole('button', { name: 'v3 of 3', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'v1', exact: true }).click();
  await studio
    .column('B')
    .getByRole('button', { name: /^Choose this/u })
    .click();

  await studio.send().click();

  await expect(studio.rail()).toContainText(
    'Sent to juniper. It resumes now.',
    { timeout: 8000 },
  );
  const [sent] = await studio.stack.received();
  expect(sent?.body.questionId).toBe(questionId);
  expect(sent?.body.answers).toEqual([{ selected: ['Grouped by bench'] }]);
});

test('Later goes back to Needs you', async () => {
  await studio.open();
  await studio.expectFrames();

  await studio.later().click();

  await expect(page).toHaveURL(/\/\?needsYou=open$/u);
});
