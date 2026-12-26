import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
test.describe.configure({ mode: 'serial' });

const askId = 'c0000000-0000-4000-8000-000000000031';
const nextId = 'c0000000-0000-4000-8000-000000000032';
const expiredId = 'c0000000-0000-4000-8000-000000000033';

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;
let stack: QuestionStackDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  stack = new QuestionStackDriver({ page, missionControl, briefing });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test.afterEach(async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('a permission ask shows the tool, the whole command as text, the directory, the reason and the time left', async () => {
  await stack.open('ok', 'permission');

  await expect(stack.dialog()).toContainText('sparrow wants to run Bash');
  await expect(stack.dialog().getByText(/^1[34]m \d\ds left$/u)).toBeVisible();
  await expect(
    stack.dialog().locator('[data-part="permission-cwd"]'),
  ).toContainText('/.claude/worktrees/907');
  await expect(
    stack.dialog().locator('[data-part="permission-reason"]'),
  ).toContainText('Rebuild the standards package');
  const command = await stack.command().textContent();
  expect(command?.split('\n')).toHaveLength(4);
  expect(command).toContain('<img src=x onerror=alert(1)>');
  await expect(stack.dialog().locator('img[src="x"]')).toHaveCount(0);
  await expect(stack.command().locator('code')).toHaveCSS(
    'white-space',
    'pre-wrap',
  );
  expect(await stack.overflow()).toBeLessThanOrEqual(0);
});

test('the bar offers Allow once and Deny, and never an always allow', async () => {
  await stack.open('ok', 'permission');

  await expect(stack.allowOnce()).toBeEnabled();
  await expect(stack.deny()).toBeEnabled();
  await expect(stack.dialog().getByText(/always/iu)).toHaveCount(0);
  await expect(stack.send()).toHaveCount(0);
});

test('Allow once sends an allow decision and no note, and the card leaves', async () => {
  await stack.open('ok', 'permission');

  await stack.allowOnce().click();

  await expect(stack.dialog()).toHaveCount(0);
  expect(await stack.received()).toEqual([
    {
      itemId: 'b0000000-0000-4000-8000-000000000031',
      body: { questionId: askId, answers: [], decision: { behavior: 'allow' } },
    },
  ]);
});

test('Deny opens an optional note and sends it as the reason', async () => {
  await stack.open('ok', 'permission');

  await stack.deny().click();
  await expect(stack.denialNote()).toBeFocused();
  await expect(stack.received()).resolves.toEqual([]);
  await stack.denialNote().fill('Use the staging bench instead.');
  await stack.sendDenial().click();

  await expect(stack.dialog()).toHaveCount(0);
  expect(await stack.received()).toEqual([
    {
      itemId: 'b0000000-0000-4000-8000-000000000031',
      body: {
        questionId: askId,
        answers: [],
        decision: { behavior: 'deny', note: 'Use the staging bench instead.' },
      },
    },
  ]);
});

test('Deny with the note left empty sends a plain denial, and Back takes the choice back', async () => {
  await stack.open('ok', 'permission');

  await stack.deny().click();
  await stack.dialog().getByRole('button', { name: 'Back' }).click();
  await expect(stack.allowOnce()).toBeVisible();
  await stack.deny().click();
  await stack.denialNote().fill('   ');
  await stack.sendDenial().click();

  await expect(stack.dialog()).toHaveCount(0);
  const [sent] = await stack.received();
  expect(sent?.body.decision).toEqual({ behavior: 'deny' });
});

test('a failed send keeps the decision for Retry', async () => {
  await stack.open('fail-once', 'permission');

  await stack.allowOnce().click();
  await expect(stack.status()).toContainText("Couldn't send");
  await stack.dialog().getByRole('button', { name: 'Retry' }).click();

  await expect(stack.dialog()).toHaveCount(0);
  const sent = await stack.received();
  expect(sent.map((entry) => entry.body.decision)).toEqual([
    { behavior: 'allow' },
    { behavior: 'allow' },
  ]);
});

test('a failed card brought back into view cannot be retried by a tap meant for the card before', async () => {
  await stack.open('fail-once', 'permission-pair');
  await stack.allowOnce().click();
  await expect(stack.status()).toContainText("Couldn't send");
  const next = stack.dialog().getByRole('button', { name: 'Next question' });
  await next.click();
  await expect(stack.dialog()).toContainText('swift wants to run Bash');
  await stack
    .dialog()
    .getByRole('button', { name: 'Previous question' })
    .click();
  await expect(stack.dialog()).toContainText('sparrow wants to run Bash');

  const retry = stack.dialog().getByRole('button', { name: 'Retry' });
  await expect(retry).toBeDisabled();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  expect(await stack.received()).toHaveLength(1);
  await expect(retry).toBeEnabled();
  await retry.click();

  await expect(stack.dialog()).toContainText('swift wants to run Bash');
  expect(await stack.received()).toHaveLength(2);
});

test('a permission ask past its expiry reads Expired and cannot be answered', async () => {
  await stack.open('ok', 'permission-expired');

  await expect(
    stack.dialog().locator('[data-part="permission-left"]'),
  ).toHaveText('Expired');
  await expect(stack.status()).toContainText('Expired');
  await expect(stack.allowOnce()).toHaveCount(0);
  await expect(stack.deny()).toHaveCount(0);
  await page.keyboard.press('1');
  expect(await stack.received()).toEqual([]);
});

test('a card that runs out while open turns to Expired by itself', async () => {
  await stack.open('ok', 'permission-expiring');
  await expect(stack.allowOnce()).toBeEnabled();

  await expect(stack.status()).toContainText('Expired', { timeout: 15_000 });
  await expect(stack.allowOnce()).toHaveCount(0);
  expect(await stack.received()).toEqual([]);
});

test('a 409 for an ask that has just run out shows Expired', async () => {
  await stack.open('conflict-expired', 'permission-expiring');

  await stack.allowOnce().click();

  await expect(stack.status()).toContainText('Expired');
  await expect(stack.allowOnce()).toHaveCount(0);
});

test('a 409 for an ask with plenty of time left reads Expired too', async () => {
  await stack.open('conflict-expired', 'permission');
  await expect(stack.dialog().getByText(/^1[34]m \d\ds left$/u)).toBeVisible();

  await stack.allowOnce().click();

  await expect(stack.status()).toContainText('Expired');
  await expect(stack.status()).not.toContainText('withdrew');
  await expect(stack.allowOnce()).toHaveCount(0);
});

test('an ask the agent withdrew with time left reads Expired', async () => {
  await stack.open('ok', 'permission');

  await stack.close('outcome=withdrawn&reason=agent', askId);

  await expect(stack.status()).toContainText('Expired');
  await expect(stack.status()).not.toContainText('withdrew');
  await expect(stack.allowOnce()).toHaveCount(0);
});

test('an ask withdrawn with no reason reads Expired', async () => {
  await stack.open('ok', 'permission');

  await stack.close('outcome=withdrawn', askId);

  await expect(stack.status()).toContainText('Expired');
  await expect(stack.allowOnce()).toHaveCount(0);
});

test('an ask closed because I’m away was switched off keeps that line', async () => {
  await stack.open('ok', 'permission');

  await stack.close('outcome=withdrawn&reason=away-off', askId);

  await expect(stack.status()).toContainText('you switched "I\'m away" off');
  await expect(stack.status()).not.toContainText('Expired');
});

test('an ask cancelled with its session keeps that line', async () => {
  await stack.open('ok', 'permission');

  await stack.close('outcome=cancelled', askId);

  await expect(stack.status()).toContainText('session ended');
  await expect(stack.status()).not.toContainText('Expired');
});

test('an ask answered in Dash says so, with what was chosen', async () => {
  await stack.open('ok', 'permission');

  await stack.close('outcome=answered&answeredIn=dash', askId);

  await expect(stack.status()).toContainText('Already answered in Dash');
  await expect(stack.allowOnce()).toHaveCount(0);
});

test('a permission ask that arrives while one is on show takes neither key nor tap from it', async () => {
  await stack.open('ok', 'permission');
  await expect(stack.allowOnce()).toBeEnabled();

  await stack.post('open?item=ask-permission-next');
  await expect(stack.counter()).toHaveText('2 of 2');
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await expect(stack.dialog()).toContainText('sparrow wants to run Bash');
  expect(await stack.received()).toEqual([]);

  await stack.allowOnce().click();

  await expect(stack.dialog()).toContainText('swift wants to run Bash');
  const [sent, ...rest] = await stack.received();
  expect(sent?.body.questionId).toBe(askId);
  expect(rest).toEqual([]);
});

test('a card that shifts into view cannot be answered by a tap meant for the card before', async () => {
  await stack.open('ok', 'question-then-permission');
  await stack.close('outcome=answered&answeredIn=terminal');
  await expect(stack.status()).toContainText('terminal');

  await stack.moveOn().click();

  await expect(stack.dialog()).toContainText('sparrow wants to run Bash');
  await expect(stack.allowOnce()).toBeDisabled();
  await expect(stack.deny()).toBeDisabled();
  await page.keyboard.press('1');
  expect(await stack.received()).toEqual([]);
  await expect(stack.allowOnce()).toBeEnabled();
});

test('a push link opens the stack on the card of the ask it names', async () => {
  await stack.post('scenario?name=permission-pair');
  await stack.post('answer-mode?mode=ok');
  await page.goto(`/?needsYou=open&permissionAsk=${nextId}`);
  await briefing.listening();

  await expect(stack.dialog()).toBeVisible();
  await expect(stack.dialog()).toContainText('swift wants to run Bash');
  await expect(stack.counter()).toHaveText('2 of 2');
  await expect(stack.dialog()).toContainText(
    'git push origin feat/907-permission-request-card',
  );
});

test('a push link for an ask no longer open falls back to the first card', async () => {
  await stack.post('scenario?name=permission');
  await page.goto(`/?needsYou=open&permissionAsk=${expiredId}`);
  await briefing.listening();

  await expect(stack.dialog()).toContainText('sparrow wants to run Bash');
});

test('at 390px the card and bar fit without sideways scrolling', async () => {
  await stack.open('ok', 'permission');
  await page.setViewportSize({ width: 390, height: 844 });

  await expect(stack.allowOnce()).toBeVisible();
  expect(await stack.overflow()).toBeLessThanOrEqual(0);
  expect(await stack.footerBelowViewport()).toBeLessThanOrEqual(0);
  const box = await stack.allowOnce().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await stack.deny().click();
  await expect(stack.denialNote()).toBeVisible();
  expect(await stack.overflow()).toBeLessThanOrEqual(0);
  expect(await stack.footerBelowViewport()).toBeLessThanOrEqual(0);
});

test('a permission ask of someone else’s agent shows no way to answer it, in the stack or on its page', async () => {
  const watchedId = 'c0000000-0000-4000-8000-000000000035';
  const decisions = page.getByRole('button', { name: /^(Allow once|Deny)$/u });
  await stack.open('ok', 'permission-watched');

  await expect(stack.command()).toHaveText('pnpm db:migrate');
  const scope = page.getByText('Allows this one run only.');
  await expect(scope).toHaveCount(0);
  await expect(
    stack.dialog().getByRole('button', { name: 'Later' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(decisions).toHaveCount(0);
  await page.keyboard.press('1');
  await page.keyboard.press('Enter');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/questions/${watchedId}`);
  await expect(page.locator('[data-part="permission-command"]')).toHaveText(
    'pnpm db:migrate',
  );
  await expect(scope).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(decisions).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send' })).toHaveCount(0);
  expect(await stack.received()).toEqual([]);
});
