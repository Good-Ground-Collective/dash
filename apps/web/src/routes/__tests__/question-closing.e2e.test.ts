import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
test.describe.configure({ mode: 'serial' });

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

const closings = [
  {
    name: 'answered in the terminal',
    query: 'outcome=answered&answeredIn=terminal',
    line: 'otter got its answer in the terminal.',
  },
  {
    name: 'withdrawn by the agent',
    query: 'outcome=withdrawn&answeredIn=terminal&reason=agent',
    line: 'otter withdrew this question.',
  },
  {
    name: 'session ended',
    query: 'outcome=cancelled',
    line: "otter's session ended before you answered.",
  },
  {
    name: 'answered on another device',
    query: 'outcome=answered&answeredIn=dash',
    line: 'Already answered on another device.',
  },
  {
    name: 'I’m away switched off',
    query: 'outcome=withdrawn&reason=away-off',
    line: `Back to the terminal: you switched "I'm away" off.`,
  },
] as const;

for (const closing of closings) {
  test(`${closing.name} replaces the answer bar with its line, and the card stays until the person moves on`, async () => {
    await stack.open();

    await stack.close(closing.query);

    await expect(stack.status()).toHaveText(closing.line);
    await expect(stack.send()).toHaveCount(0);
    await page.waitForTimeout(4500);
    await expect(stack.counter()).toHaveText('1 of 2');
    await expect(stack.status()).toHaveText(closing.line);
    await expect(stack.send()).toHaveCount(0);

    await stack.moveOn().click();

    await expect(stack.dialog()).toContainText('heron');
    await expect(stack.counter()).toHaveText('1 of 1');
    expect(await stack.received()).toEqual([]);
  });
}

test('a card nobody picked on stays on show when it closes in the terminal, answers nothing, and goes once the person moves on', async () => {
  await stack.open();

  await stack.close('outcome=answered&answeredIn=terminal');
  await page.waitForTimeout(4500);

  await expect(stack.counter()).toHaveText('1 of 2');
  await expect(stack.status()).toHaveText(
    'otter got its answer in the terminal.',
  );
  await expect(stack.send()).toHaveCount(0);
  await page.keyboard.press('1');
  await expect(stack.send()).toHaveCount(0);
  expect(await stack.received()).toEqual([]);

  await stack.moveOn().click();

  await expect(stack.dialog()).toContainText('heron');
  await expect(stack.counter()).toHaveText('1 of 1');
  await expect(stack.dialog()).not.toContainText('otter');
  expect(await stack.received()).toEqual([]);

  await stack.close(
    'outcome=answered&answeredIn=terminal',
    'c0000000-0000-4000-8000-000000000013',
  );
  await stack
    .dialog()
    .getByRole('button', { name: 'Done', exact: true })
    .click();
  await expect(stack.dialog()).toHaveCount(0);
});

test('a card closed under a pick stays on show with no Send and answers nothing, and the arrows step on as well', async () => {
  await stack.open();
  await stack.option(/Dense table/u).click();

  await stack.close('outcome=answered&answeredIn=terminal');
  await page.waitForTimeout(4500);

  await expect(stack.counter()).toHaveText('1 of 2');
  await expect(stack.send()).toHaveCount(0);
  await page.keyboard.press('1');
  expect(await stack.received()).toEqual([]);

  await stack.dialog().getByRole('button', { name: 'Next question' }).click();

  await expect(stack.dialog()).toContainText('heron');
  await expect(stack.counter()).toHaveText('1 of 1');
  expect(await stack.received()).toEqual([]);
});

test('a shown card whose item resolved without a close stays on show, and a Send on it carries its own question id', async () => {
  await stack.open();

  await stack.resolve('ask-layout');
  await page.waitForTimeout(4500);

  await expect(stack.counter()).toHaveText('1 of 2');
  await expect(stack.dialog()).toContainText('otter');
  expect(await stack.received()).toEqual([]);

  await stack.answerLayoutAndColumns();
  await stack.send().click();

  await expect
    .poll(async () => (await stack.received()).length)
    .toBeGreaterThan(0);
  const sent = await stack.received();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.body.questionId).toBe('c0000000-0000-4000-8000-000000000012');
});
