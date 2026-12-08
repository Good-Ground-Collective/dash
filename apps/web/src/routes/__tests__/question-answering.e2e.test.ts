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

test('Send stays disabled until every question has an answer, and the footer says what is missing', async () => {
  await stack.open();
  await expect(stack.send()).toBeDisabled();
  await expect(stack.dialog()).toContainText('Answer both questions to send');

  await stack.option(/Dense table/u).click();
  await expect(stack.send()).toBeDisabled();
  await expect(stack.dialog()).toContainText('Still to answer: Columns');

  await stack.option('1 Tool').click();
  await stack.option('4 Started').click();
  await expect(stack.send()).toBeEnabled();
  await expect(stack.dialog()).toContainText('Dense table · Tool, Started');

  await stack.option('1 Tool').click();
  await stack.option('4 Started').click();
  await expect(stack.send()).toBeDisabled();
});

test('a single choice swaps the preview at once, and a multiSelect toggles several', async () => {
  await stack.open();
  await expect(
    stack.dialog().getByLabel('Preview of Dense table'),
  ).toBeVisible();

  await stack.option(/Grouped by bench/u).click();

  await expect(
    stack.dialog().getByLabel('Preview of Grouped by bench'),
  ).toContainText('mac-mini · 3');
  await stack.option('2 Branch').click();
  await stack.option('3 Tokens').click();
  await expect(stack.option('2 Branch', true)).toBeVisible();
  await expect(stack.option('3 Tokens', true)).toBeVisible();
  await expect(stack.option(/Dense table/u, false)).toBeVisible();
});

test('keys 1 to 4 pick on the question that holds focus, else the first still unanswered', async () => {
  await stack.open();

  await page.keyboard.press('2');
  await expect(stack.option(/Grouped by bench/u, true)).toBeVisible();
  await expect(
    stack.dialog().getByLabel('Preview of Grouped by bench'),
  ).toBeVisible();

  await page.keyboard.press('1');
  await expect(stack.option('1 Tool', true)).toBeVisible();
  await expect(stack.option(/Grouped by bench/u, true)).toBeVisible();

  await stack.option(/Grouped by bench/u).focus();
  await page.keyboard.press('1');
  await expect(stack.option(/Dense table/u, true)).toBeVisible();
  await expect(stack.option('1 Tool', true)).toBeVisible();
});

test('typing in Other is never taken for an option key, and its text is sent as other', async () => {
  await stack.open();

  await stack.dialog().getByRole('button', { name: 'Other…' }).first().click();
  const field = stack.dialog().getByLabel('Other', { exact: true });
  await expect(field).toBeFocused();
  await page.keyboard.type('1 grouped by owner');

  await expect(field).toHaveValue('1 grouped by owner');
  await expect(stack.option(/Dense table/u, false)).toBeVisible();
  await stack.option('2 Branch').click();
  await stack.send().click();
  await expect(
    stack.dialog().getByText('Call it .github/merge-policy.yml?'),
  ).toBeVisible();
  const [sent] = await stack.received();
  expect(sent?.body.answers).toEqual([
    { selected: [], other: '1 grouped by owner' },
    { selected: ['Branch'] },
  ]);
});

test('Send posts the question id and answers, removes the card and moves to the next one', async () => {
  await stack.open();
  await expect(stack.counter()).toHaveText('1 of 2');

  await stack.answerLayoutAndColumns();
  await stack.send().click();

  await expect(stack.counter()).toHaveText('1 of 1');
  await expect(stack.dialog()).toContainText('heron');
  await expect(stack.status()).toHaveCount(0);
  expect(await stack.received()).toEqual([
    {
      itemId: 'b0000000-0000-4000-8000-000000000014',
      body: {
        questionId: 'c0000000-0000-4000-8000-000000000012',
        answers: [
          { selected: ['Dense table'] },
          { selected: ['Tool', 'Started'] },
        ],
      },
    },
  ]);
});

test('a question with a yes and a no shows a quick row of two big buttons', async () => {
  await stack.open();
  await stack.dialog().getByRole('button', { name: 'Next question' }).click();

  const row = stack.dialog().locator('ul.options[data-quick="true"]');
  await expect(row.getByRole('button')).toHaveCount(3);
  const yes = await stack.option(/Yes/u).boundingBox();
  const no = await stack.option(/No/u).boundingBox();
  expect(yes?.height).toBeGreaterThanOrEqual(56);
  expect(Math.abs((yes?.y ?? 0) - (no?.y ?? 99))).toBeLessThan(2);
  await stack.option(/Yes/u).click();
  await stack.send().click();

  await expect(stack.counter()).toHaveText('1 of 1');
  await expect(stack.dialog()).toContainText('otter');
});

test('Later moves to the next card without answering', async () => {
  await stack.open();

  await stack.dialog().getByRole('button', { name: 'Later' }).click();

  await expect(stack.counter()).toHaveText('2 of 2');
  await expect(stack.dialog()).toContainText('heron');
  expect(await stack.received()).toEqual([]);
});

test('a failed send keeps the card and the picks, and Retry resends the same answer', async () => {
  await stack.open('fail-once');
  await stack.answerLayoutAndColumns();

  await stack.send().click();

  await expect(stack.status()).toHaveText(
    "Couldn't send. Your answer is kept.",
  );
  await expect(stack.option(/Dense table/u, true)).toBeVisible();
  await expect(stack.counter()).toHaveText('1 of 2');
  await expect(stack.option('1 Tool')).toBeDisabled();
  await expect(stack.option(/Dense table/u)).toBeDisabled();
  await stack.option('1 Tool').click({ force: true });
  await stack.dialog().getByRole('button', { name: 'Retry' }).click();

  await expect(stack.counter()).toHaveText('1 of 1');
  const [first, second] = await stack.received();
  expect(second).toEqual(first);
  expect(first?.body.answers.every((entry) => entry.selected.length > 0)).toBe(
    true,
  );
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
  test(`${closing.name} replaces the answer bar with its line, then the card leaves after 4 seconds`, async () => {
    await stack.open();

    await stack.close(closing.query);

    await expect(stack.status()).toHaveText(closing.line);
    await expect(stack.send()).toHaveCount(0);
    await expect(stack.counter()).toHaveText('1 of 2');
    await expect(stack.counter()).toHaveText('1 of 1', { timeout: 8000 });
    await expect(stack.dialog()).toContainText('heron');
  });
}

test('a card closed under a pick stays on show with no Send and answers nothing, until the person steps on', async () => {
  await stack.open();
  await stack.option(/Dense table/u).click();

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

  await stack.dialog().getByRole('button', { name: 'Next question' }).click();

  await expect(stack.dialog()).toContainText('heron');
  await expect(stack.counter()).toHaveText('1 of 1', { timeout: 8000 });
  expect(await stack.received()).toEqual([]);
});

test('a card that left the list, held by focus alone, leaves soon after focus moves out of the question', async () => {
  await stack.open();
  await stack.option(/Dense table/u).focus();

  await stack.resolve('ask-layout');
  await page.waitForTimeout(4500);

  await expect(stack.counter()).toHaveText('1 of 2');
  await expect(stack.dialog()).toContainText('otter');
  await expect(stack.option(/Dense table/u)).toBeFocused();

  await stack.blur();

  await expect(stack.counter()).toHaveText('1 of 1', { timeout: 3000 });
  await expect(stack.dialog()).toContainText('heron');
  expect(await stack.received()).toEqual([]);
});

test('a card picked on keeps its id when the stack reorders before Send, and the POST carries it', async () => {
  await stack.open();
  await stack.dialog().getByRole('button', { name: 'Next question' }).click();
  await expect(stack.dialog()).toContainText('heron');
  await stack.option(/Yes/u).click();

  await stack.close(
    'outcome=answered&answeredIn=terminal',
    'c0000000-0000-4000-8000-000000000012',
  );
  await page.waitForTimeout(4500);

  await expect(stack.counter()).toHaveText('1 of 1');
  await expect(stack.dialog()).toContainText('heron');
  await expect(stack.option(/Yes/u, true)).toBeVisible();
  await stack.send().click();

  await expect
    .poll(async () => (await stack.received()).length)
    .toBeGreaterThan(0);
  const sent = await stack.received();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.body).toEqual({
    questionId: 'c0000000-0000-4000-8000-000000000013',
    answers: [{ selected: ['Yes'] }],
  });
});

test('a send that loses the race shows the winning answer from the 409, then the card leaves', async () => {
  await stack.open('conflict-dash');
  await stack.answerLayoutAndColumns();

  await stack.send().click();

  await expect(stack.status()).toHaveText(
    'Already answered on another device: Tool, Started.',
  );
  await expect(stack.counter()).toHaveText('1 of 1', { timeout: 8000 });
});

test('a 409 for a question closed in the terminal says so', async () => {
  await stack.open('conflict-terminal');
  await stack.answerLayoutAndColumns();

  await stack.send().click();

  await expect(stack.status()).toHaveText(
    'otter got its answer in the terminal.',
  );
});

const looks = [
  { theme: 'disciplined', mode: 'light' },
  { theme: 'disciplined', mode: 'dark' },
  { theme: 'characters', mode: 'light' },
  { theme: 'characters', mode: 'dark' },
] as const;

for (const look of looks) {
  test(`${look.theme} ${look.mode} at 390px: no horizontal scroll and 44px targets`, async () => {
    await page.request.post(`${missionControl}/api/auth/appearance/update`, {
      data: look,
    });
    await stack.open();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      look.theme,
    );
    await expect(page.locator('html')).toHaveAttribute('data-mode', look.mode);
    await stack
      .dialog()
      .getByRole('button', { name: 'Other…' })
      .first()
      .click();

    expect(await stack.overflow()).toBeLessThanOrEqual(0);
    const targets = stack.dialog().locator('button:not(:disabled), textarea');
    for (const box of await targets.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    )) {
      expect(box).toBeGreaterThanOrEqual(44);
    }
    await stack.option(/Dense table/u).click();
    await stack.option('1 Tool').click();
    await expect(
      stack.dialog().getByRole('button', { name: 'Send to otter' }),
    ).toBeEnabled();
  });
}

test.afterAll(async () => {
  await page.request.post(`${missionControl}/api/auth/appearance/update`, {
    data: { theme: 'characters', mode: 'light' },
  });
});
