import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  missionChatTaskId,
  missionChatThreadId,
} from './support/objectives/mission/mission-chat-stub.ts';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';
import { MissionDialogDriver } from './support/objectives/mission/mission-dialog-driver.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const taskPath = `/api/tasks/${missionChatTaskId}`;

test.describe.configure({ mode: 'serial' });

let page: Page;
let mission: MissionPageDriver;
let decision: MissionDialogDriver;
let briefing: BriefingDriver;
let missionControl = '';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  decision = new MissionDialogDriver({ page, missionControl });
  briefing = new BriefingDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('the panel renders from the mission chat before any snapshot arrives', async () => {
  await mission.setMission('none');
  await mission.setChat('running');
  await page.goto(epicPath);

  const row = mission.chatRow();
  await expect(row).toContainText('Running');
  await expect(row).toContainText('Atlas');
  await expect(row).toContainText('Studio Mac');
  await expect(row.getByRole('link', { name: 'Open chat' })).toHaveAttribute(
    'href',
    `/tasks/${missionChatThreadId}`,
  );
  await expect(mission.region()).not.toContainText('reported');
  await expect(
    mission.headerControls().getByRole('button', { name: 'Resume' }),
  ).toHaveCount(0);
});

test('Pause and Resume post to the task and swap places', async () => {
  await mission.setChat('running');
  await page.goto(epicPath);
  const row = mission.chatRow();
  const controls = mission.headerControls();

  await controls.getByRole('button', { name: 'Pause' }).click();
  await expect(row).toContainText('Paused');
  await expect(controls.getByRole('button', { name: 'Pause' })).toHaveCount(0);
  expect(await mission.controlsReceived()).toEqual([`${taskPath}/pause`]);

  await controls.getByRole('button', { name: 'Resume' }).click();
  await expect(row).toContainText('Running');
  await expect(controls.getByRole('button', { name: 'Pause' })).toBeVisible();
  expect(await mission.controlsReceived()).toEqual([
    `${taskPath}/pause`,
    `${taskPath}/resume`,
  ]);
});

test('Stop confirms, posts to the task’s stop, and shows Stopping with no controls', async () => {
  await mission.setMission('running');
  await mission.setChat('running');
  await page.goto(epicPath);
  const row = mission.chatRow();
  await expect(page.getByText('Stop mission', { exact: true })).toBeHidden();
  await expect(mission.reportedStop()).toHaveCount(0);

  const controls = mission.headerControls();
  await controls.locator('summary', { hasText: 'Stop' }).click();
  await controls.getByRole('button', { name: 'Cancel' }).click();
  expect(await mission.controlsReceived()).toEqual([]);

  await controls.locator('summary', { hasText: 'Stop' }).click();
  await controls.getByRole('button', { name: 'Stop mission' }).click();

  await expect(row).toContainText('Stopping');
  await expect(controls).toHaveCount(0);
  expect(await mission.controlsReceived()).toEqual([`${taskPath}/stop`]);
});

test('an ended mission keeps its final state and chat link, and the reported mission its Stop', async () => {
  await mission.setMission('running');
  await mission.setChat('ended');
  await page.goto(epicPath);

  const row = mission.chatRow();
  await expect(row).toContainText('Cancelled');
  await expect(row.getByRole('link', { name: 'Open chat' })).toBeVisible();
  await expect(
    mission.headerControls().getByRole('button', { name: /Pause|Resume/u }),
  ).toHaveCount(0);
  await expect(
    mission.headerControls().locator('summary', { hasText: 'Stop' }),
  ).toHaveCount(0);
  await expect(mission.reportedStop()).toBeVisible();
  await expect(mission.region()).toContainText('reported 1 minute ago');
});

for (const javaScriptEnabled of [true, false]) {
  test(`Pause and Stop from another tab stay on it with JavaScript ${javaScriptEnabled ? 'on' : 'off'}`, async ({
    browser,
    baseURL,
  }) => {
    await mission.setMission('running');
    await mission.setChat('running');
    const context = await browser.newContext({
      baseURL: baseURL ?? '',
      javaScriptEnabled,
      storageState: await page.context().storageState(),
    });
    const sent = await context.newPage();
    const controls = sent.locator('[data-part="objective-actions"]');
    const current = sent.getByRole('link', { name: /^Work/u });
    await sent.goto('/objectives/E_passkeys?tab=work');

    await controls.getByRole('button', { name: 'Pause' }).click();
    await expect(
      controls.getByRole('button', { name: 'Resume' }),
    ).toBeVisible();
    await expect(current).toHaveAttribute('aria-current', 'page');

    await controls.locator('summary', { hasText: 'Stop' }).click();
    await controls.getByRole('button', { name: 'Stop mission' }).click();
    await expect(controls).toHaveCount(0);
    await expect(current).toHaveAttribute('aria-current', 'page');
    await context.close();
  });
}

/** The stub's chat that can be read and written to, as the epic's mission chat. */
class StubChat {
  static async start(): Promise<void> {
    await StubChat.control('start?state=running');
    await mission.setChat('running&chat=stub');
  }

  static async control(path: string): Promise<void> {
    await page.request.post(`${missionControl}/api/tasks/__stub/chat/${path}`);
  }
}

test('the sidebar and strip tell who runs the mission', async () => {
  await mission.setMission('running');
  await StubChat.start();
  await page.setViewportSize(desktop);
  await page.goto(epicPath);

  const facts = mission.runFacts();
  await expect(facts).toContainText('Atlas');
  await expect(facts).toContainText('Studio Mac');
  await expect(facts).toContainText('$1.25');
  await expect(facts.locator('dd.reviewer')).toHaveText(['octocat', 'hubot']);
  const strip = mission.strip();
  await expect(strip).toContainText('Atlas');
  await expect(strip).toContainText('Studio Mac');
  await expect(strip).toContainText('Personal');
  await expect(
    mission.sidebar().locator('[data-part="objective-progress"]'),
  ).toBeVisible();

  const chat = await page.locator('[data-part="task-chat"]').boundingBox();
  const side = await mission.sidebar().boundingBox();
  expect(side?.x ?? 0).toBeGreaterThanOrEqual(
    (chat?.x ?? 0) + (chat?.width ?? 0),
  );
  const headings = mission.sidebar().getByRole('heading', { level: 2 });
  await expect(headings).toHaveText(['Waves', 'This mission']);
});

test('the strip follows the chat: the tool step, then Waiting, then Paused', async () => {
  await mission.setMission('running');
  await StubChat.start();
  await page.goto(epicPath);
  await briefing.listening();
  const doing = mission.strip().locator('[data-part="mission-strip-doing"]');

  await expect(doing).toHaveText('Read');
  await StubChat.control('says?text=Found%20it.');
  await expect(doing).toHaveText('Waiting');

  await mission.setChat('paused&chat=stub');
  await page.goto(epicPath);
  await expect(doing).toHaveText('Paused');
});

test('a mission started from a terminal has no strip and no run facts', async () => {
  await mission.setMission('running');
  await mission.setChat('none');
  await page.goto(epicPath);

  await expect(mission.waves()).toBeVisible();
  await expect(
    mission.sidebar().locator('[data-part="objective-progress"]'),
  ).toBeVisible();
  await expect(mission.strip()).toHaveCount(0);
  await expect(mission.runFacts()).toHaveCount(0);
});

test('on a phone the strip leads and the sidebar stacks under the chat', async () => {
  await mission.setMission('running');
  await StubChat.start();
  await page.setViewportSize(phone);
  await page.goto(epicPath);
  await expect(mission.runFacts()).toBeVisible();

  const tops = [];
  for (const part of [
    mission.strip(),
    page.locator('[data-part="task-chat"]'),
    mission.sidebar(),
    mission.panel(),
  ]) {
    tops.push((await part.boundingBox())?.y ?? Number.NaN);
  }
  expect(tops).toEqual(tops.toSorted((a, b) => a - b));
  expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
  await page.setViewportSize(desktop);
});

const looks = [desktop, phone].flatMap((size) =>
  (['light', 'dark'] as const).map((colorScheme) => ({ size, colorScheme })),
);

for (const { size, colorScheme } of looks) {
  test(`the mission chat row holds at ${size.width} px in ${colorScheme}`, async () => {
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme });

    for (const [snapshot, state, label] of [
      ['none', 'running', 'Running'],
      ['running', 'running', 'Running'],
      ['running', 'paused', 'Paused'],
      ['running', 'stopping', 'Stopping'],
      ['running', 'ended', 'Cancelled'],
    ] as const) {
      await mission.setMission(snapshot);
      await mission.setChat(state);
      await page.goto(epicPath);
      const row = mission.chatRow();
      const pill = row.getByText(label, { exact: true });
      await expect(pill).toBeVisible();
      await expect(mission.region().getByText(/^reported /u)).toHaveCount(
        snapshot === 'none' ? 0 : 1,
      );
      if (size === phone) {
        await TapTargets.expectTallEnough(
          row.getByRole('link', { name: 'Open chat' }),
        );
      }
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      if (state !== 'running' && state !== 'paused') continue;

      const controls = mission.headerControls();
      const stop = controls.locator('summary', { hasText: 'Stop' });
      const pause = controls.getByRole('button', {
        name: state === 'paused' ? 'Resume' : 'Pause',
      });
      const first = await pause.boundingBox();
      const last = await stop.boundingBox();
      expect(last?.y, 'the controls share one row').toBe(first?.y);
      expect(last?.x ?? 0).toBeGreaterThan(first?.x ?? 0);
      if (size === phone) {
        await TapTargets.expectTallEnough(stop);
        await TapTargets.expectTallEnough(pause);
        await expect(stop.getByText('Stop')).toBeHidden();
        await expect(pause.getByText(/Pause|Resume/u)).toBeHidden();
        await stop.click();
        await expect(
          controls.getByRole('button', { name: 'Stop mission' }),
        ).toBeInViewport({ ratio: 1 });
        expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('Open shows the artifact and comments over the page, and Escape or Close answer nothing', async () => {
  await decision.show();
  const dialog = decision.dialog();

  await decision.open();
  await expect(page).toHaveURL(/\/objectives\/E_passkeys\?tab=mission$/u);
  await expect(decision.studio.iframe('A')).toBeVisible();
  await expect(decision.studio.rail()).toContainText('Comments · 2');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(decision.opener()).toBeFocused();

  await decision.open();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(decision.opener()).toBeFocused();

  await decision.open();
  await decision.studio.expectFrames();
  await decision.studio.iframe('A').focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await decision.answersReceived()).toEqual([]);
});

test('a pinned comment posts, and the recommended option sends the note and folds the card', async () => {
  await decision.show();
  await decision.open();
  const { studio } = decision;

  await studio.expectFrames();
  await studio.commentButton().click();
  await expect(studio.commentButton()).toHaveAttribute('aria-pressed', 'true');
  await expect(studio.pickerBar()).toHaveCount(0);
  await studio.comment({ key: 'A', selector: '#markup', body: 'Too wide.' });
  await expect(studio.rail()).toContainText('Too wide.');
  await expect(studio.rail()).not.toContainText('on its next step');
  await page.keyboard.press('Escape');
  await expect(studio.pickerBar()).toHaveCount(0);
  await expect(decision.dialog()).toBeVisible();

  await studio.rail().getByLabel('General note for juniper').fill('Ship it.');
  await decision.option('Dense table').click();

  await expect(decision.dialog()).toHaveCount(0);
  await expect(decision.card()).toHaveAttribute('data-state', 'answered');
  await expect(decision.card()).toContainText('Dense table');
  expect(await decision.answersReceived()).toEqual([
    [{ selected: ['Dense table'], other: 'Ship it.' }],
  ]);
  await page.goto('/');
  await expect(page.getByText('Which layout should the Benches')).toHaveCount(
    0,
  );
});

test('a passage of a document takes a comment, and an answer from the terminal closes the question live', async () => {
  await decision.show('studio-document');
  await decision.open();
  const { studio } = decision;
  await expect(
    studio.documentFrame().getByRole('heading', { name: 'Rollout notes' }),
  ).toBeVisible();

  await studio.selectPassage({ selector: 'main p', text: 'grouped layout' });
  await studio
    .selectionBar()
    .getByRole('button', { name: 'Comment on selection' })
    .click();
  await studio.composer().getByRole('textbox').fill('Say which Monday.');
  await studio.composer().getByRole('button', { name: 'Comment' }).click();
  await expect(studio.rail()).toContainText('Say which Monday.');
  const title = await decision.title();
  expect(title, `Got the title "${title}", wanted the question.`).not.toBe('');

  await studio.post(
    `needs-you/__stub/close?question=${QuestionStudioDriver.QUESTION_ID}&outcome=answered&answeredIn=terminal`,
  );
  await expect(decision.dialog()).toContainText(/terminal/iu);
  await expect(decision.dialog()).toHaveAccessibleName(title);
  await expect(
    decision.dialog().locator('[data-part="studio-decision-option"]'),
  ).toHaveCount(0);
});

test('a phone opens the artifact sheet instead of the dialog', async () => {
  await decision.show();
  await page.setViewportSize(phone);

  await decision.opener().click();

  await expect(decision.studio.phoneSheet()).toBeVisible();
  await expect(decision.dialog()).toHaveCount(0);
});
