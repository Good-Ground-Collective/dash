import { expect, type Page, test } from '@playwright/test';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

test.describe.configure({ mode: 'serial' });

const ids = QuestionStudioDriver.VERSION_IDS;
const markupText = '<img src=x onerror=alert(1)> Total';
const statusBar = 'Picker on: hover to outline, click an element to comment';

let page: Page;
let studio: QuestionStudioDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  studio = await QuestionStudioDriver.begin({ browser, baseURL, testInfo });
  page = studio.page;
});

test('Comment turns picker mode on with a status bar, and Done turns it off', async () => {
  await studio.open();
  await studio.expectFrames();

  await studio.commentButton().click();

  await expect(studio.commentButton()).toHaveAttribute('aria-pressed', 'true');
  await expect(studio.pickerBar()).toContainText(statusBar);
  await studio.pickerBar().getByRole('button', { name: 'Done' }).click();
  await expect(studio.pickerBar()).toHaveCount(0);
  await expect(studio.commentButton()).toHaveAttribute('aria-pressed', 'false');
});

test('Escape turns picker mode off, from the page and from inside a frame', async () => {
  await studio.open();
  await studio.expectFrames();

  await studio.commentButton().click();
  await page.keyboard.press('Escape');
  await expect(studio.pickerBar()).toHaveCount(0);

  await studio.commentButton().click();
  await studio.iframe('A').focus();
  await page.keyboard.press('Escape');
  await expect(studio.pickerBar()).toHaveCount(0);
});

test('Escape inside a frame with the composer open leaves the Comment control and the frame in agreement', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();
  await studio.frame('A').locator('#markup').click();
  await expect(studio.composer()).toBeVisible();

  await studio.iframe('A').focus();
  await page.keyboard.press('Escape');

  await expect(studio.composer()).toHaveCount(0);
  await expect(studio.commentButton()).toHaveAttribute('aria-pressed', 'false');
  await expect(studio.pickerBar()).toHaveCount(0);
  await studio.frame('A').locator('#markup').click();
  await expect(studio.composer()).toHaveCount(0);
});

test('picker mode is on in every visible frame', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();

  await studio.frame('B').locator('#markup').click();

  await expect(studio.composer()).toContainText(
    'Comment on B · Grouped by bench',
  );
});

test('picking an element opens a composer beside it with the quoted snippet as plain text', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();

  await studio.frame('A').locator('#markup').click();

  const composer = studio.composer();
  await expect(composer).toContainText('Comment on A · Dense table');
  await expect(composer.locator('[data-part="comment-snippet"]')).toHaveText(
    `“${markupText}”`,
  );
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  await expect(
    composer.getByLabel('What should juniper change here?'),
  ).toBeFocused();
  await expect(composer).toContainText(
    'Goes to juniper with the element and v3',
  );
  const panel = await page
    .locator('[data-part="comment-popover"]')
    .boundingBox();
  const frame = await studio.iframe('A').boundingBox();
  expect(panel?.x).toBeGreaterThanOrEqual((frame?.x ?? 0) + 1);
  expect(panel?.y).toBeGreaterThanOrEqual(0);

  await composer.getByRole('button', { name: 'Cancel' }).click();
  await expect(composer).toHaveCount(0);
  await expect(studio.pickerBar()).toBeVisible();
});

test('Comment posts the version, variant, body and anchor, and the pin appears with its number', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();

  await studio.comment({
    key: 'A',
    selector: '#markup',
    body: 'Show this as text.',
  });

  const posted = (await studio.posted()).at(-1);
  expect(posted).toMatchObject({
    version: 3,
    variantKey: 'A',
    body: 'Show this as text.',
    anchor: { selector: '#markup', textSnippet: markupText },
  });
  await expect(studio.pin('A', 3)).toBeVisible();
  await expect(studio.pin('A', 1)).toBeVisible();
  const thread = studio.thread(3);
  await expect(thread).toContainText('Show this as text.');
  await expect(thread).toContainText(`v3 · Variant A · “${markupText}”`);
  await expect(thread).toContainText('Sent to juniper');
  await expect(thread).toContainText(
    'juniper reads it on its next step and answers with a new version or a question.',
  );
});

test('clicking a pin brings its thread into view, and selecting a thread scrolls the frame to its pin', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();
  await studio.comment({
    key: 'A',
    selector: '#footer-note',
    body: 'Footer is too quiet.',
  });
  await studio.frame('A').locator('h1').scrollIntoViewIfNeeded();
  await expect(studio.pin('A', 3)).toBeHidden();

  await studio.thread(3).getByRole('button').first().click();

  await expect(studio.pin('A', 3)).toBeVisible();

  await studio.thread(1).getByRole('button').first().click();
  await expect(studio.pin('A', 1)).toBeVisible();
  await studio.pin('A', 1).click();
  await expect(studio.thread(1)).toHaveAttribute('data-focused', 'true');
  await expect(studio.thread(1)).toBeInViewport();
});

test('a thread is a button reachable from the keyboard', async () => {
  await studio.open();
  await studio.expectFrames();

  const select = studio.thread(1).getByRole('button').first();
  await select.focus();
  await expect(select).toBeFocused();
  await expect(select).toContainText('Show the tool only while it is running');
  await expect(select).toContainText('v2 · Variant A · “Tool”');
  await expect(select).toContainText('juniper made v3');
});

test('a thread that lost its element on a new version says Not attached, and a moved one re-attaches by its text', async () => {
  await studio.open();
  await studio.expectFrames();
  const bar = studio.topBar();
  await bar.getByRole('button', { name: 'v3 of 3', exact: true }).click();
  await page.getByRole('menuitem', { name: 'v1', exact: true }).click();
  await expect(studio.iframe('A')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v1}/A\\?`, 'u'),
  );
  await studio.commentButton().click();
  await studio.comment({
    key: 'A',
    selector: '#legacy-note',
    body: 'Drop it.',
  });
  await studio.comment({ key: 'A', selector: '#total-v1', body: 'Round it.' });
  await expect(studio.pin('A', 3)).toBeVisible();
  await expect(studio.pin('A', 4)).toBeVisible();

  await page.getByRole('button', { name: 'Back to v3' }).click();

  await expect(studio.thread(3)).toContainText('Not attached in v3');
  await expect(studio.thread(3)).toContainText(
    'Made on v1. Nothing in v3 matches that element, so it has no pin.',
  );
  await expect(studio.pin('A', 3)).toHaveCount(0);
  await expect(studio.thread(4)).toContainText('Sent to juniper');
  await expect(studio.thread(4)).not.toContainText('Not attached');
  await expect(studio.pin('A', 4)).toBeVisible();

  await bar.getByRole('button', { name: 'v3 of 3', exact: true }).click();
  await page.getByRole('menuitem', { name: 'v1', exact: true }).click();

  await expect(studio.thread(3)).not.toContainText('Not attached');
  await expect(studio.pin('A', 3)).toBeVisible();
});

test('See v3 shows the version that answered a comment, and Resolve marks a thread resolved', async () => {
  await studio.open();
  await studio.expectFrames();
  const bar = studio.topBar();
  await bar.getByRole('button', { name: 'v3 of 3', exact: true }).click();
  await page.getByRole('menuitem', { name: 'v1', exact: true }).click();
  await expect(page.locator('[data-part="studio-viewing"]')).toBeVisible();

  await studio.thread(1).getByRole('button', { name: 'See v3' }).click();

  await expect(
    bar.getByRole('button', { name: 'v3 of 3', exact: true }),
  ).toBeVisible();
  await expect(studio.iframe('A')).toHaveAttribute(
    'src',
    new RegExp(`/v/${ids.v3}/A\\?`, 'u'),
  );

  await studio
    .thread(1)
    .getByRole('button', { name: /^Resolve/u })
    .click();

  await expect(studio.thread(1)).toContainText('Resolved');
  await expect(studio.pin('A', 1)).toHaveCount(0);
});

test('a comment made elsewhere appears in the rail without a reload', async () => {
  await studio.open();
  await studio.expectFrames();

  await studio.post('artifacts/__stub/arrive?body=Seen%20from%20the%20phone');

  await expect(studio.rail()).toContainText('Seen from the phone');
});

test('a failed post says so and keeps the composer, and the next pick starts without it', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();
  await studio.post('artifacts/__stub/fail');
  await studio.frame('A').locator('#markup').click();
  await studio.composer().getByRole('textbox').fill('Will fail.');

  await studio.composer().getByRole('button', { name: 'Comment' }).click();

  await expect(studio.composer()).toContainText(
    'The comment could not be sent. Try again.',
  );

  await studio.composer().getByRole('button', { name: 'Cancel' }).click();
  await studio.frame('B').locator('#markup').click();

  await expect(studio.composer()).toBeVisible();
  await expect(studio.composer().getByRole('alert')).toHaveCount(0);
});

test('a failed note does not show in the composer, and a failed comment does not show in the note field', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.post('artifacts/__stub/fail');
  await studio.rail().getByRole('textbox').fill('Will fail.');
  await studio.rail().getByRole('button', { name: 'Send note' }).click();
  await expect(studio.rail().getByRole('alert')).toContainText(
    'The note could not be sent',
  );

  await studio.commentButton().click();
  await studio.frame('A').locator('#markup').click();

  await expect(studio.composer().getByRole('alert')).toHaveCount(0);
});

test('a failed Resolve says so on its thread, and Resolve works again afterwards', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.post('artifacts/__stub/fail');
  const resolve = studio.thread(1).getByRole('button', {
    name: 'Resolve comment 1',
  });

  await resolve.click();

  await expect(studio.thread(1)).toContainText(
    'The comment could not be resolved. Try again.',
  );
  await expect(studio.thread(1)).not.toContainText('Resolved');
  await resolve.click();
  await expect(studio.thread(1)).toContainText('Resolved');
});

test('pins and picking survive a change of width, which reloads each frame', async () => {
  await studio.open();
  await studio.expectFrames();
  await studio.commentButton().click();
  await studio.comment({
    key: 'A',
    selector: '#markup',
    body: 'Show this as text.',
  });
  await expect(studio.pin('A', 3)).toBeVisible();

  await studio
    .topBar()
    .getByRole('button', { name: 'Wide', exact: true })
    .click();

  await expect(studio.pin('A', 3)).toBeVisible();
  await expect(studio.commentButton()).toHaveAttribute('aria-pressed', 'true');
  await studio.frame('A').locator('#total-now').click();
  await expect(studio.composer()).toBeVisible();
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode}: the composer, pins and threads`, async ({}, testInfo) => {
    await page.request.post(
      `${studio.missionControl}/api/auth/appearance/update`,
      { data: look },
    );
    await studio.open();
    await studio.expectFrames();
    await studio.commentButton().click();
    await studio.comment({
      key: 'A',
      selector: '#markup',
      body: 'Show this as text.',
    });
    await studio.frame('A').locator('#total-now').click();
    await expect(studio.composer()).toBeVisible();

    expect(await studio.overflow()).toBeLessThanOrEqual(0);
    await ScreenShot.attachPart({
      part: studio.studio(),
      name: `${look.theme}-${look.mode}-comment-desktop`,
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
