import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  missionChatTaskId,
  missionChatThreadId,
} from './support/objectives/mission/mission-chat-stub.ts';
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

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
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
