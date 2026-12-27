import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { desktop, phone } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { ChatPictures } from './support/tasks/chat-pictures.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const receivedSchema = z.object({
  sent: z.array(z.string()),
  wholeReads: z.number(),
});

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let mission: MissionPageDriver;
let briefing: BriefingDriver;

/** The mission chat in the Mission tab, and the stub's control over what Mission Control says. */
class Chat {
  static window(): Locator {
    return page.locator('[data-part="task-chat"]');
  }

  static transcript(): Locator {
    return page.getByRole('list', { name: 'Transcript' });
  }

  static composer(): Locator {
    return page.getByLabel('Message');
  }

  /** The message box's Send, not the one an open question has. */
  static send(): Locator {
    return page
      .getByRole('button', { name: 'Send', exact: true })
      .and(page.locator('[type="submit"]'));
  }

  static async box(part: Locator) {
    const box = await part.boundingBox();
    if (!box) {
      throw new Error(`Wanted a drawn box for ${String(part)}, got none`);
    }
    return box;
  }

  /** The box and its button sit under the transcript and above the window's bottom border. */
  static async expectComposerInside(): Promise<void> {
    const window = await Chat.box(Chat.window());
    const list = await Chat.box(Chat.transcript());
    const box = await Chat.box(Chat.composer());
    const send = await Chat.box(Chat.send());
    const bottom = window.y + window.height;
    expect(box.y).toBeGreaterThanOrEqual(list.y + list.height);
    expect(box.y + box.height).toBeLessThanOrEqual(bottom);
    expect(send.y + send.height).toBeLessThanOrEqual(bottom);
  }

  static async control(path: string): Promise<void> {
    await page.request.post(`${missionControl}/api/tasks/__stub/chat/${path}`);
  }

  /** A running chat, linked to the passkeys epic as its mission chat. */
  static async start(): Promise<void> {
    await Chat.control('start?state=running&objective=E_passkeys');
    await mission.setChat('running&chat=stub');
  }

  static async open(): Promise<void> {
    await page.goto(epicPath);
    await briefing.listening();
    await expect(Chat.transcript()).toBeVisible();
  }

  /** A first visit would save the browser's zone and load everything again, so it is saved ahead. */
  static async saveTimeZone(): Promise<void> {
    const timeZone = await page.evaluate(
      () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    await page.request.post(`${missionControl}/api/people/me/time-zone`, {
      data: { timeZone },
    });
  }

  static async addLines(count: number): Promise<void> {
    for (let line = 1; line <= count; line += 1) {
      await Chat.control(`says?text=Checked%20file%20${line}&silent=1`);
    }
  }

  static async received(): Promise<z.infer<typeof receivedSchema>> {
    const response = await page.request.get(
      `${missionControl}/api/tasks/__stub/chat/received`,
    );
    return receivedSchema.parse(await response.json());
  }

  /** How far the transcript is scrolled from its newest line, and how much it has to scroll. */
  static async scroll(): Promise<{ below: number; overflow: number }> {
    return Chat.transcript().evaluate((list) => ({
      below: list.scrollHeight - list.scrollTop - list.clientHeight,
      overflow: list.scrollHeight - list.clientHeight,
    }));
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  briefing = new BriefingDriver({ page, missionControl });
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await objectives.connectGithub();
  await objectives.scenario('populated');
  await Chat.saveTimeZone();
});

test('the Mission tab shows the chat’s history and streams new text', async () => {
  await Chat.start();
  await Chat.open();

  const lines = Chat.transcript().getByRole('listitem');
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText('Why is the importer slow?');

  await Chat.control('delta?text=The%20queue%20is%20slow');
  await expect(Chat.transcript()).toContainText('The queue is slow');
  await Chat.control('says?text=The%20queue%20is%20slow.');
  await expect(Chat.transcript()).toContainText('The queue is slow.');
  await expect(lines).toHaveCount(4);
});

for (const size of [desktop, phone]) {
  test(`the transcript scrolls inside the window above the box at ${size.width} px`, async () => {
    await page.setViewportSize(size);
    await Chat.start();
    await Chat.addLines(30);
    await Chat.open();

    await expect.poll(async () => (await Chat.scroll()).below).toBeLessThan(2);
    expect((await Chat.scroll()).overflow).toBeGreaterThan(0);

    await Chat.expectComposerInside();
    const window = await Chat.box(Chat.window());
    expect(window.height).toBeLessThanOrEqual(size.height);
    expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
  });
}

test('the box stays inside the window with images and refusals at 390 px', async () => {
  await page.setViewportSize(phone);
  await Chat.start();
  await Chat.addLines(30);
  await Chat.open();

  await page
    .locator('[data-part="chat-attach"] input')
    .setInputFiles(
      [1, 2, 3, 4, 5].map((n) => ChatPictures.png(`picture-${n}.png`)),
    );
  await expect(page.locator('[data-part="chat-preview"]')).toHaveCount(4);
  await expect(page.locator('[data-part="chat-attach-refusal"]')).toBeVisible();
  await Chat.control('refuse-next');
  await Chat.composer().fill('Look at these');
  await Chat.send().click();
  await expect(Chat.window().getByRole('alert').last()).toBeVisible();
  await expect(Chat.composer()).toHaveValue('Look at these');

  await Chat.expectComposerInside();
  await expect.poll(async () => (await Chat.scroll()).below).toBeLessThan(2);
  expect((await Chat.scroll()).overflow).toBeGreaterThan(0);
});

for (const size of [desktop, phone]) {
  test(`an open question shows in the transcript above the box at ${size.width} px`, async () => {
    const stack = new QuestionStackDriver({ page, missionControl, briefing });
    await page.setViewportSize(size);
    await stack.post('answer-mode?mode=ok');
    await Chat.start();
    await Chat.open();
    await stack.post('scenario?name=empty');
    await Chat.control('ask');
    await stack.post('open?item=ask-layout');

    const asked = Chat.transcript().locator('[data-part="chat-decision"]');
    await expect(asked).toContainText('Which layout');
    await expect.poll(async () => (await Chat.scroll()).below).toBeLessThan(2);
    await Chat.expectComposerInside();
  });
}

test('editing a waiting message stays inside the transcript at 390 px', async () => {
  await page.setViewportSize(phone);
  await Chat.start();
  await Chat.open();
  const text = 'Try a smaller batch size before touching the queue';
  await Chat.composer().fill(text);
  await Chat.send().click();
  const line = Chat.transcript()
    .getByRole('listitem')
    .filter({ hasText: text });
  await expect(line).toHaveAttribute('data-state', 'waiting');

  await line.getByRole('button', { name: 'Edit', exact: true }).click();

  const save = Chat.transcript().getByRole('button', { name: 'Save' });
  await expect(save).toBeVisible();
  const overflow = await Chat.transcript().evaluate(
    (list) => list.scrollWidth - list.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const list = await Chat.box(Chat.transcript());
  const button = await Chat.box(save);
  expect(button.x).toBeGreaterThanOrEqual(list.x);
  expect(button.x + button.width).toBeLessThanOrEqual(list.x + list.width);
});

test('a new line follows to the bottom unless the owner scrolled up', async () => {
  await Chat.start();
  await Chat.addLines(30);
  await Chat.open();
  await expect.poll(async () => (await Chat.scroll()).below).toBeLessThan(2);

  await Chat.control('says?text=Found%20it');
  await expect(Chat.transcript()).toContainText('Found it');
  await expect.poll(async () => (await Chat.scroll()).below).toBeLessThan(2);

  await Chat.transcript().hover();
  await page.mouse.wheel(0, -600);
  await expect
    .poll(async () => (await Chat.scroll()).below)
    .toBeGreaterThan(100);
  const top = await Chat.transcript().evaluate((list) => list.scrollTop);
  await Chat.control('says?text=Still%20going');
  await expect(Chat.transcript()).toContainText('Still going');

  expect(await Chat.transcript().evaluate((list) => list.scrollTop)).toBe(top);
});

test('a message sent from the tab reaches the chat and shows in it', async () => {
  await Chat.start();
  await Chat.open();

  await Chat.composer().fill('Try the batch size first');
  await Chat.send().click();

  await expect(Chat.composer()).toHaveValue('');
  await expect(Chat.transcript()).toContainText('Try the batch size first');
  expect((await Chat.received()).sent).toEqual(['Try the batch size first']);
});

test('live refreshes of the page leave the transcript alone', async () => {
  await mission.setMission('running');
  await Chat.start();
  await Chat.open();
  const { wholeReads } = await Chat.received();

  await mission.announceUpdate();
  await Chat.control('state?state=cancelled');

  await expect(page.locator('[data-part="chat-ended"]')).toBeVisible();
  expect((await Chat.received()).wholeReads).toBe(wholeReads);
});

test('a mission control leaves the transcript alone', async () => {
  await mission.setMission('running');
  await Chat.start();
  await Chat.open();
  const { wholeReads } = await Chat.received();
  const controls = mission.headerControls();

  await controls.getByRole('button', { name: 'Pause' }).click();

  await expect(controls.getByRole('button', { name: 'Resume' })).toBeVisible();
  expect((await Chat.received()).wholeReads).toBe(wholeReads);
});

test('a mission chat that starts while the page is open has its lines read once', async () => {
  await mission.setMission('running');
  await page.goto(epicPath);
  await briefing.listening();
  await expect(Chat.window()).toHaveCount(0);

  await Chat.start();
  await mission.announceUpdate();

  await expect(Chat.transcript().getByRole('listitem')).toHaveCount(3);
  expect((await Chat.received()).wholeReads).toBe(1);
});

test('the chat keeps its lines across a visit to another tab', async () => {
  await Chat.start();
  await Chat.open();
  await page.getByRole('link', { name: /^Work/u }).click();
  await expect(Chat.window()).toHaveCount(0);
  await Chat.control('says?text=Said%20while%20you%20were%20away');

  await page.getByRole('link', { name: /^Mission/u }).click();

  await expect(Chat.transcript()).toContainText('Said while you were away');
});

test('a mission whose credentials were revoked says so on its row', async () => {
  await Chat.control(
    'start?state=failed&failureReason=credentials_revoked&objective=E_passkeys',
  );
  await mission.setChat('failed&chat=stub');
  await page.setViewportSize(phone);
  await page.goto(epicPath);

  const row = mission.chatRow();
  await expect(row).toHaveAttribute('data-standing', 'failed');
  await expect(
    row.getByText('Failed: Its credentials were revoked', { exact: true }),
  ).toBeVisible();
  expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
});

test('an objective with no mission shows no chat', async () => {
  await mission.setMission('running');
  await page.goto(epicPath);

  await expect(mission.region()).toBeVisible();
  await expect(Chat.window()).toHaveCount(0);
  await expect(page.getByText('Loading the chat…')).toHaveCount(0);
});
