import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { chatThreadId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const receivedSchema = z.object({
  edits: z.array(
    z.object({
      seq: z.number(),
      text: z.string(),
      sendNow: z.boolean().optional(),
    }),
  ),
});

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The chat's waiting messages as the person sees them, and the stub's control over them. */
class Chat {
  static transcript(): Locator {
    return page.getByRole('list', { name: 'Transcript' });
  }

  static line(text: string): Locator {
    return Chat.transcript().getByRole('listitem').filter({ hasText: text });
  }

  static editor(): Locator {
    return page.getByRole('textbox', { name: 'Edit message' });
  }

  static sendNow(): Locator {
    return page.getByRole('button', { name: 'Send now' });
  }

  static edit(): Locator {
    return page.getByRole('button', { name: 'Edit', exact: true });
  }

  static async box(part: Locator) {
    const box = await part.boundingBox();
    if (!box) {
      throw new Error(`Wanted a drawn box for ${String(part)}, got none`);
    }
    return box;
  }

  static async control(path: string): Promise<void> {
    await page.request.post(`${missionControl}/api/tasks/__stub/chat/${path}`);
  }

  /** Posts a message from the box and waits for it to show as waiting, as line 4. */
  static async say(text: string): Promise<void> {
    const composer = page.getByLabel('Message', { exact: true });
    await composer.fill(text);
    await composer.press('Enter');
    await expect(Chat.line(text)).toHaveAttribute('data-state', 'waiting');
  }

  static async edits(): Promise<z.infer<typeof receivedSchema>['edits']> {
    const response = await page.request.get(
      `${missionControl}/api/tasks/__stub/chat/received`,
    );
    return receivedSchema.parse(await response.json()).edits;
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
});

test.beforeEach(async () => {
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await Chat.control('start?state=running');
  await page.goto(`/tasks/${chatThreadId}`);
  await briefing.listening();
});

test('a waiting message is dashed with its two controls until it is delivered', async () => {
  await Chat.say('Try the batch size');

  const line = Chat.line('Try the batch size');
  await expect(line.locator('p')).toHaveCSS('border-top-style', 'dashed');
  await expect(line.getByRole('button')).toHaveCount(2);
  await expect(Chat.sendNow()).toHaveCount(1);
  await expect(Chat.edit()).toHaveCount(1);

  await Chat.control('deliver?seq=4');

  await expect(line.locator('p')).toHaveCSS('border-top-style', 'solid');
  await expect(line.getByRole('button')).toHaveCount(0);
});

test('send now, by button or on the focused bubble, patches the text to be read now', async () => {
  await Chat.say('Read me');

  await Chat.sendNow().click();
  await expect.poll(Chat.edits).toHaveLength(1);
  await page
    .getByRole('group', { name: 'Not yet read' })
    .press('Control+Enter');

  await expect.poll(Chat.edits).toEqual([
    { seq: 4, text: 'Read me', sendNow: true },
    { seq: 4, text: 'Read me', sendNow: true },
  ]);
  await Chat.control('deliver?seq=4');
  await expect(Chat.sendNow()).toHaveCount(0);
});

test('send now says nothing when the agent had already fetched the message', async () => {
  await Chat.say('Too quick');
  await Chat.control('take-next');

  const answered = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await Chat.sendNow().click();
  expect((await answered).status()).toBe(409);

  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an edit saves on Enter, and Escape leaves the message as it was', async () => {
  await Chat.say('Frist');

  await Chat.edit().click();
  await Chat.editor().fill('Dropped');
  await Chat.editor().press('Escape');
  await expect(Chat.line('Frist')).toBeVisible();

  await Chat.edit().click();
  await Chat.editor().fill('First');
  await Chat.editor().press('Enter');

  await expect(Chat.editor()).toHaveCount(0);
  await expect(Chat.line('First')).toHaveAttribute('data-state', 'waiting');
  expect(await Chat.edits()).toEqual([{ seq: 4, text: 'First' }]);
});

test('a refused edit keeps the delivered text and says so', async () => {
  await Chat.say('As sent');
  await Chat.edit().click();
  await Chat.editor().fill('Too late');
  await Chat.control('take-next');

  await Chat.editor().press('Enter');

  await expect(Chat.editor()).toHaveCount(0);
  await expect(Chat.line('As sent')).toBeVisible();
  await expect(Chat.transcript()).not.toContainText('Too late');
  await expect(page.getByRole('alert')).toContainText('already has this');
});

test('an edit left open when the chat ends keeps its text and can’t be saved', async () => {
  await Chat.say('Draft');
  await Chat.edit().click();
  await Chat.editor().fill('Half typed');

  await Chat.control('state?state=done');
  await expect(page.getByText('This chat has ended.')).toBeVisible();

  await expect(Chat.editor()).toHaveValue('Half typed');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await Chat.editor().press('Enter');
  await Chat.editor().press('Control+Enter');
  await expect(Chat.editor()).toHaveValue('Half typed');
  expect(await Chat.edits()).toEqual([]);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(Chat.editor()).toHaveCount(0);
});

test('an edit made in another tab shows here', async () => {
  await Chat.say('Before');

  await Chat.control('edits?seq=4&text=After');

  await expect(Chat.line('After')).toHaveAttribute('data-state', 'waiting');
});

test('on a phone the waiting controls are touch size and nothing scrolls sideways', async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  await Chat.say('From the phone');

  for (const button of [Chat.sendNow(), Chat.edit()]) {
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await Chat.edit().click();
  await expect(Chat.editor()).toBeVisible();
  expect(
    await Chat.transcript().evaluate(
      (list) => list.scrollWidth - list.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const list = await Chat.box(Chat.transcript());
  const save = await Chat.box(page.getByRole('button', { name: 'Save' }));
  expect(save.x).toBeGreaterThanOrEqual(list.x);
  expect(save.x + save.width).toBeLessThanOrEqual(list.x + list.width);
  expect(save.y).toBeGreaterThanOrEqual(list.y);
  expect(save.y + save.height).toBeLessThanOrEqual(list.y + list.height);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
