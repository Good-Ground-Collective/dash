import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { chatThreadId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const receivedSchema = z.object({
  sent: z.array(z.string()),
  posted: z.array(z.object({ text: z.string(), sendNow: z.boolean() })),
});
const touchTarget = 44;

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;
let stack: QuestionStackDriver;

/** The chat on the thread page as the person sees it, and the stub's control over what Mission Control says. */
class Chat {
  static transcript(): Locator {
    return page.getByRole('list', { name: 'Transcript' });
  }

  static composer(): Locator {
    return page.getByLabel('Message');
  }

  static send(): Locator {
    return page.getByRole('button', { name: 'Send', exact: true });
  }

  static interrupt(): Locator {
    return page.getByRole('button', { name: 'Interrupt', exact: true });
  }

  static cancel(): Locator {
    return page.getByRole('button', { name: 'Cancel', exact: true });
  }

  static question(): Locator {
    return page.locator('[data-part="chat-decision"][data-state="open"]');
  }

  /** Every question card in the stream, oldest first. */
  static decisions(): Locator {
    return Chat.transcript().locator('[data-part="chat-decision"]');
  }

  /** Opens the chat with two open questions, the layout one asked first, and both on Needs you. */
  static async askTwo() {
    await Chat.open();
    await stack.post('scenario?name=empty');
    await Chat.control('ask?two=1');
    await stack.post('open?item=ask-layout');
    await stack.post('open?item=ask-banner');
    await expect(Chat.question()).toHaveCount(2);
    return { older: Chat.decisions().first(), newer: Chat.decisions().last() };
  }

  static async control(path: string): Promise<void> {
    await page.request.post(`${missionControl}/api/tasks/__stub/chat/${path}`);
  }

  static async open(state = 'running'): Promise<void> {
    await Chat.control(`start?state=${state}`);
    await page.goto(`/tasks/${chatThreadId}`);
    await briefing.listening();
  }

  static async received(): Promise<z.infer<typeof receivedSchema>> {
    const response = await page.request.get(
      `${missionControl}/api/tasks/__stub/chat/received`,
    );
    return receivedSchema.parse(await response.json());
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  stack = new QuestionStackDriver({ page, missionControl, briefing });
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await stack.post('answer-mode?mode=ok');
});

test('the page lists the transcript in order, with the tool input folded away', async () => {
  await Chat.open();

  const lines = Chat.transcript().getByRole('listitem');
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText('Why is the importer slow?');
  await expect(lines.nth(1)).toContainText('Let me look at the importer.');
  await expect(lines.nth(2)).toContainText('Read');
  await expect(lines.nth(2).locator('pre')).toBeHidden();

  await lines.nth(2).getByText('Read', { exact: true }).click();
  await expect(lines.nth(2).locator('pre')).toContainText('src/importer.ts');
});

test('another member’s line carries their name on the left, and one’s own does not', async () => {
  await Chat.open();

  await Chat.control('says?text=I%20can%20look&by=Grace%20Hopper');

  const lines = Chat.transcript().getByRole('listitem');
  await expect(lines).toHaveCount(4);
  await expect(lines.nth(3).locator('[data-part="chat-author"]')).toHaveText(
    'Grace Hopper',
  );
  await expect(lines.nth(0).locator('[data-part="chat-author"]')).toHaveCount(
    0,
  );
  const theirs = await lines.nth(3).locator('p').boundingBox();
  const own = await lines.nth(0).locator('p').boundingBox();
  const list = await Chat.transcript().boundingBox();
  expect(theirs?.x).toBe(list?.x);
  expect(own?.x).toBeGreaterThan(theirs?.x ?? Infinity);
});

test('streamed text shows as it is written and is replaced by the stored line', async () => {
  await Chat.open();

  await Chat.control('delta?text=The%20queue%20');
  await Chat.control('delta?text=is%20the%20slow%20part');
  const streamed = Chat.transcript().getByText('The queue is the slow part');
  await expect(streamed).toBeVisible();
  await expect(Chat.transcript().getByRole('listitem')).toHaveCount(4);

  await Chat.control('says?text=The%20queue%20is%20the%20slow%20part.');

  await expect(
    Chat.transcript().getByText('The queue is the slow part.'),
  ).toBeVisible();
  await expect(Chat.transcript().getByRole('listitem')).toHaveCount(4);
});

test('a line stored while the stream was down is read again once it reconnects', async () => {
  await Chat.open();

  await Chat.control('says?text=Said%20while%20away&silent=1');
  await briefing.control('drop');

  await expect(Chat.transcript()).toContainText('Said while away');
});

test('a message shows at once, clears the box, and is stored', async () => {
  await Chat.open();

  await Chat.composer().fill('Try the batch size first');
  await Chat.send().click();

  await expect(Chat.composer()).toHaveValue('');
  await expect(Chat.transcript()).toContainText('Try the batch size first');
  expect((await Chat.received()).sent).toEqual(['Try the batch size first']);
  await expect(Chat.transcript().getByRole('listitem')).toHaveCount(4);
});

test('a refused message shows the reason and comes back into the box', async () => {
  await Chat.open();
  await Chat.control('refuse-next');

  await Chat.composer().fill('Hello again');
  await Chat.send().click();

  await expect(page.getByRole('alert')).toContainText('This chat has ended');
  await expect(Chat.composer()).toHaveValue('Hello again');
  await expect(Chat.transcript()).not.toContainText('Hello again');
});

test('Ctrl+Enter or Cmd+Enter sends to be read now, Enter and the button do not, and Shift+Enter makes a line', async () => {
  await Chat.open();

  await Chat.composer().fill('First line');
  await Chat.composer().press('Shift+Enter');
  await expect(Chat.composer()).toHaveValue('First line\n');

  await Chat.composer().press('Control+Enter');
  await expect(Chat.composer()).toHaveValue('');
  await Chat.composer().fill('  Stop and read this  ');
  await Chat.composer().press('Meta+Enter');
  await expect(Chat.composer()).toHaveValue('');
  await Chat.composer().fill('After this step');
  await Chat.composer().press('Enter');
  await expect(Chat.composer()).toHaveValue('');
  await Chat.composer().fill('When you are done');
  await Chat.send().click();

  await expect
    .poll(async () => (await Chat.received()).posted)
    .toEqual([
      { text: 'First line', sendNow: true },
      { text: 'Stop and read this', sendNow: true },
      { text: 'After this step', sendNow: false },
      { text: 'When you are done', sendNow: false },
    ]);
});

test('Ctrl+Enter or Cmd+Enter while a word is still being composed sends nothing', async () => {
  await Chat.open();
  await Chat.composer().fill('Half a wor');

  for (const modifier of ['ctrlKey', 'metaKey']) {
    await Chat.composer().dispatchEvent('keydown', {
      key: 'Enter',
      [modifier]: true,
      isComposing: true,
    });
  }
  await expect(Chat.composer()).toHaveValue('Half a wor');

  await Chat.composer().fill('A whole word');
  await Chat.composer().press('Control+Enter');

  await expect
    .poll(async () => (await Chat.received()).posted)
    .toEqual([{ text: 'A whole word', sendNow: true }]);
});

test('a running chat offers Cancel and no Interrupt', async () => {
  await Chat.open();

  await expect(Chat.cancel()).toBeVisible();
  await expect(Chat.interrupt()).toHaveCount(0);
});

test('a paused chat says sending a message picks it back up, and sending queues it again', async () => {
  await Chat.open('resumable');

  await expect(page.locator('[data-part="task-state"]')).toContainText(
    'Paused',
  );
  await expect(page.locator('[data-part="task-state"]')).toContainText(
    'Send a message to pick up',
  );

  await Chat.composer().fill('Pick this back up');
  await Chat.send().click();

  await expect(page.locator('[data-part="task-state"]')).toContainText(
    'Queued',
  );
});

test('a chat that ended takes no more messages', async () => {
  await Chat.open('done');

  await expect(page.locator('[data-part="chat-ended"]')).toBeVisible();
  await expect(Chat.composer()).toHaveCount(0);
});

test('a question the agent asks shows where it was asked, and answering it there folds it and closes it in Needs you', async () => {
  await Chat.open();
  await stack.post('scenario?name=empty');
  await Chat.control('ask');
  await stack.post('open?item=ask-layout');

  await expect(Chat.question()).toContainText('Which layout');
  await Chat.question()
    .getByRole('button', { name: /Dense table/u })
    .click();
  await Chat.question().getByRole('button', { name: '1 Tool' }).click();
  await Chat.question().getByRole('button', { name: /^Send/u }).click();

  await expect(Chat.question()).toHaveCount(0);
  await expect(Chat.decisions()).toHaveText([/Layout\s*Dense table · Tool/u]);
  expect((await stack.received()).map(({ body }) => body.questionId)).toEqual([
    'c0000000-0000-4000-8000-000000000012',
  ]);
  const listed = await page.request.get(`${missionControl}/api/needs-you`);
  expect(
    z.object({ items: z.array(z.unknown()) }).parse(await listed.json()),
  ).toEqual({ items: [] });
});

test('a question answered somewhere else folds its card to the answer', async () => {
  await Chat.open();
  await stack.post('scenario?name=empty');
  await Chat.control('ask');
  await stack.post('open?item=ask-layout');
  await expect(Chat.question()).toContainText('Which layout');

  await stack.close('outcome=answered&answeredIn=terminal');
  await expect(Chat.question()).toHaveCount(0);
  await Chat.control('close?answer=Dense%20table');
  await stack.resolve('ask-layout');

  await expect(Chat.question()).toHaveCount(0);
  await expect(Chat.decisions()).toHaveText([/Layout\s*Dense table/u]);
});

test('with two questions open only the newest takes the 1 key, and answering it settles only it', async () => {
  const { older, newer } = await Chat.askTwo();
  await expect(older).toContainText('Which layout');
  await expect(newer).toContainText('merge-policy');

  await page.keyboard.press('1');

  await expect(newer.getByRole('button', { pressed: true })).toHaveCount(1);
  await expect(older.getByRole('button', { pressed: true })).toHaveCount(0);
  await newer.getByRole('button', { name: /^Send/u }).click();

  await expect(newer).toHaveAttribute('data-state', 'answered');
  await expect(older).toHaveAttribute('data-state', 'open');
  expect((await stack.received()).map(({ body }) => body.questionId)).toEqual([
    'c0000000-0000-4000-8000-000000000013',
  ]);
  const listed = await page.request.get(`${missionControl}/api/needs-you`);
  expect(
    z.object({ items: z.array(z.unknown()) }).parse(await listed.json()).items,
  ).toHaveLength(1);
});

test('with focus in the older of two open cards the 1 key picks on it, until focus leaves', async () => {
  const { older, newer } = await Chat.askTwo();
  const option = older.locator('button[aria-pressed]').nth(1);

  await option.focus();
  await page.keyboard.press('1');

  await expect(older.getByRole('button', { pressed: true })).toHaveCount(1);
  await expect(newer.getByRole('button', { pressed: true })).toHaveCount(0);

  await option.blur();
  await page.keyboard.press('1');

  await expect(newer.getByRole('button', { pressed: true })).toHaveCount(1);
});

test('on a phone the chat fits without scrolling sideways and its buttons are touch size', async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  await Chat.open();
  await Chat.control(
    'says?text=A%20very%20long%20line%20without%20a%20break%20in%20it%20aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  );
  await expect(Chat.transcript().getByRole('listitem')).toHaveCount(4);

  expect(await Chat.overflow()).toBeLessThanOrEqual(0);
  for (const button of [Chat.send(), Chat.cancel()]) {
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(touchTarget);
  }
});

test('New task offers Chat only when the chosen bench supports chat', async () => {
  await page.goto('/tasks');
  const research = page.getByRole('region', { name: 'Research', exact: true });
  const chat = research.getByRole('radio', { name: 'Chat', exact: true });

  await expect(chat).toBeVisible();

  await research.getByLabel('Bench').selectOption({ label: 'Attic' });
  await expect(chat).toHaveCount(0);

  await research.getByLabel('Bench').selectOption({ label: 'Studio Mac' });
  await expect(chat).toBeVisible();
});
