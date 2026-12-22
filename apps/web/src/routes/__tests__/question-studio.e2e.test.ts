import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';

test.describe.configure({ mode: 'serial' });

const questionId = QuestionStudioDriver.QUESTION_ID;
const ids = QuestionStudioDriver.VERSION_IDS;

let page: Page;
let studio: QuestionStudioDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({ browser, baseURL, testInfo });
  page = studio.page;
});

test('fills the window from its top left, with no main navigation', async () => {
  await studio.open();

  await studio.expectFrames();
  const box = await studio.studio().boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.y).toBe(0);
  expect(box?.width).toBe(1440);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(900);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeHidden();
});

test('the main bar gives way to Studio’s Dash link from 1168 px', async () => {
  await studio.open({ size: { width: 1167, height: 800 } });
  const navigation = page.getByRole('navigation', { name: 'Primary' });
  const home = studio.topBar().locator('a[href="/"]');

  await expect(navigation).toBeVisible();
  await expect(home).toBeHidden();

  await page.setViewportSize({ width: 1168, height: 800 });
  await expect(navigation).toBeHidden();
  await expect(home).toHaveText('Dash');
  await expect(home).toBeVisible();
});

test('the top bar has the way back, the question, who asked and when, and the switches', async () => {
  await studio.open();

  const bar = studio.topBar();
  await expect(bar.getByRole('link', { name: 'Needs you' })).toHaveAttribute(
    'href',
    '/?needsYou=open',
  );
  await expect(bar.getByRole('heading', { level: 1 })).toHaveText(
    'Which layout should the Benches page use?',
  );
  await expect(bar.locator('[data-part="studio-byline"]')).toHaveText(
    /^juniper · dash · #222 · asked \d+m ago$/u,
  );
  for (const name of ['Compare', 'A only', 'B only', 'Compact', 'Wide']) {
    await expect(bar.getByRole('button', { name, exact: true })).toBeEnabled();
  }
  await expect(
    bar.getByRole('button', { name: 'Compare', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    bar.getByRole('button', { name: 'v3 of 3', exact: true }),
  ).toBeVisible();
  await expect(studio.commentButton()).toHaveAttribute('aria-pressed', 'false');
});

test('Compare shows each variant in a labelled frame, with Recommended and Choose this', async () => {
  await studio.open();
  await studio.expectFrames();

  const a = studio.column('A');
  await expect(a).toContainText('A · Dense table');
  await expect(a).toContainText('Recommended');
  await expect(a).toContainText('Benches layout · sandboxed');
  await expect(a.getByRole('button', { name: /^Choose this/u })).toBeVisible();
  const b = studio.column('B');
  await expect(b).toContainText('B · Grouped by bench');
  await expect(b).not.toContainText('Recommended');
  await expect(b.getByRole('button', { name: /^Choose this/u })).toBeVisible();
  await expect(studio.iframe('A')).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(studio.iframe('B')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v3}/B\\?`, 'u'),
  );
});

test('compact frames render at 420 px and wide frames fill the column', async () => {
  await studio.open();
  await studio.expectFrames();

  const compact = await studio.iframe('A').boundingBox();
  expect(compact?.width).toBe(420);
  await expect(studio.iframe('A')).toHaveAttribute('src', /width=420/u);

  await studio
    .topBar()
    .getByRole('button', { name: 'Wide', exact: true })
    .click();
  await expect(studio.iframe('A')).not.toHaveAttribute('src', /width=/u);
  await studio.expectFrames();
  const wide = await studio.iframe('A').boundingBox();
  const column = await studio.column('A').boundingBox();
  expect(wide?.width).toBeGreaterThan(420);
  expect(wide?.width).toBeLessThanOrEqual(column?.width ?? 0);

  await studio
    .topBar()
    .getByRole('button', { name: 'Compact', exact: true })
    .click();
  expect((await studio.iframe('A').boundingBox())?.width).toBe(420);
});

test('A only and B only show one variant alone, and Compare brings both back', async () => {
  await studio.open();
  await studio.expectFrames();
  const bar = studio.topBar();

  await bar.getByRole('button', { name: 'B only', exact: true }).click();
  await expect(studio.column('A')).toHaveCount(0);
  await expect(studio.column('B')).toHaveCount(1);
  await expect(
    studio
      .frame('B')
      .getByRole('heading', { name: 'Layout B: Grouped by bench' }),
  ).toBeVisible();

  await bar.getByRole('button', { name: 'A only', exact: true }).click();
  await expect(studio.column('B')).toHaveCount(0);
  await expect(studio.column('A')).toHaveCount(1);

  await bar.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(studio.column('A')).toHaveCount(1);
  await expect(studio.column('B')).toHaveCount(1);
});

test('a single variant is reviewed directly: no variant label, no comparison controls, the stage width', async () => {
  await studio.open({ scenario: 'studio-single' });

  const iframe = page.locator('iframe[title="Benches layout, Dense table"]');
  await expect(iframe).toBeVisible();
  const column = studio.column('A');
  await expect(column).toContainText('Dense table');
  await expect(column).not.toContainText('A · ');
  const bar = studio.topBar();
  for (const name of ['Compare', 'A only']) {
    await expect(bar.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await expect(
    bar.getByRole('button', { name: 'Wide', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-part="option-variant-key"]')).toHaveCount(0);
  await expect(iframe).not.toHaveAttribute('src', /width=/u);
  const frame = await iframe.boundingBox();
  const stage = await page.locator('[data-part="studio-stage"]').boundingBox();
  if (frame === null || stage === null) {
    throw new Error('The frame and the stage both need a bounding box.');
  }
  expect(frame.width).toBeGreaterThan(420);
  expect(frame.width).toBeGreaterThan(stage.width * 0.8);
});

test('a document opens as a reading page: no width toggle, no variant label, wide blocks scroll in their box', async () => {
  await studio.open({ scenario: 'studio-document' });

  const iframe = page.locator('iframe[title="Rollout notes, Plan"]');
  await expect(iframe).toBeVisible();
  const document = studio.documentFrame();
  await expect(
    document.getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();
  const bar = studio.topBar();
  for (const name of ['Compact', 'Wide', 'Compare']) {
    await expect(bar.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await expect(bar.getByRole('group', { name: 'Width' })).toHaveCount(0);
  await expect(studio.column('A')).toHaveCount(0);
  await expect(page.locator('[data-part="studio-frame"]')).not.toContainText(
    'A · ',
  );

  const column = await document.locator('main.dash-reading').boundingBox();
  const frame = await iframe.boundingBox();
  if (column === null || frame === null) {
    throw new Error('The reading column and the frame need bounding boxes.');
  }
  expect(frame.width).toBeGreaterThan(900);
  expect(column.width).toBeLessThanOrEqual(44 * 16 + 1);
  expect(column.x).toBeGreaterThan(0);

  await expect(
    document.locator('p[data-source-lines]').first(),
  ).toHaveAttribute('data-source-lines', '3-3');
  for (const selector of ['table', 'pre']) {
    const box = document.locator(selector).first();
    const { scroll, client } = await box.evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    expect(scroll).toBeGreaterThanOrEqual(client);
  }
});

test('an older version loads in every frame and marks the view, and the newest comes back', async () => {
  await studio.open();
  await studio.expectFrames();
  const bar = studio.topBar();

  await bar.getByRole('button', { name: 'v3 of 3', exact: true }).click();
  await page.getByRole('menuitem', { name: 'v1', exact: true }).click();

  await expect(page.locator('[data-part="studio-viewing"]')).toContainText(
    'Viewing v1 of 3',
  );
  await expect(
    bar.getByRole('button', { name: 'v1 of 3', exact: true }),
  ).toBeVisible();
  for (const key of ['A', 'B'] as const) {
    await expect(studio.iframe(key)).toHaveAttribute(
      'src',
      new RegExp(`/v/${ids.v1}/${key}\\?`, 'u'),
    );
  }

  await page.getByRole('button', { name: 'Back to v3' }).click();
  await expect(page.locator('[data-part="studio-viewing"]')).toHaveCount(0);
  await expect(studio.iframe('A')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v3}/A\\?`, 'u'),
  );
});

test('a question that is not open answers 404', async () => {
  await studio.open();

  const response = await page.goto(
    '/questions/c0000000-0000-4000-8000-0000000000ff',
  );

  expect(response?.status()).toBe(404);
});

test('a link naming the second artifact of a two-artifact question opens Studio on it', async () => {
  await studio.open({
    scenario: 'studio-two',
    query: `?artifact=${QuestionStudioDriver.SECOND_ARTIFACT_ID}`,
  });

  await expect(
    studio.iframeOf({ title: 'Sessions empty state', key: 'A' }),
  ).toBeVisible();
  await expect(
    studio.iframeOf({ title: 'Benches layout', key: 'A' }),
  ).toHaveCount(0);
});

test('an unknown or missing artifact in the link opens the first artifact with variants', async () => {
  for (const query of ['', '?artifact=d0000000-0000-4000-8000-0000000000ff']) {
    await studio.open({ scenario: 'studio-two', query });

    await expect(
      studio.iframeOf({ title: 'Benches layout', key: 'A' }),
    ).toBeVisible();
    await expect(
      studio.iframeOf({ title: 'Sessions empty state', key: 'A' }),
    ).toHaveCount(0);
  }
});

test('a signed-out visitor goes to sign in and comes back', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const visitor = await context.newPage();

  await visitor.goto(`/questions/${questionId}`);

  await expect(visitor).toHaveURL(
    new RegExp(
      `/sign-in\\?returnTo=${encodeURIComponent(`/questions/${questionId}`)}$`,
      'u',
    ),
  );
  await context.close();
});

for (const state of ['answered', 'failed'] as const) {
  test(`the ${state} page is an ordinary page with the main navigation and Needs you, and scrolls when tall`, async () => {
    await page.goto('about:blank');
    await studio.stack.post('scenario?name=studio');
    await studio.stack.post(
      state === 'failed'
        ? 'fail?lists=2'
        : `close?question=${questionId}&outcome=withdrawn&answeredIn=none&reason=agent`,
    );
    await page.setViewportSize({ width: 1280, height: 160 });
    await page.goto(`/questions/${questionId}`);
    const content =
      state === 'failed'
        ? page.getByRole('alert')
        : page.locator('[data-part="studio-answered"]');

    await expect(content).toBeVisible();
    for (const width of [1280, 1167, 390]) {
      await page.setViewportSize({ width, height: 160 });
      await expect(
        page.getByRole('navigation', { name: 'Primary' }),
      ).toBeVisible();
      await expect(page.locator('.needs-you')).toBeVisible();
    }

    await page.mouse.wheel(0, 2000);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
  });
}
