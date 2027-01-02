import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import {
  MissionPageDriver,
  missionEpicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { ChatOptionsDriver } from './support/tasks/chat/chat-options-driver.ts';
import { chatThreadId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

test('commands are read on the box’s first focus and on a change, and a message with no pick posts no settings', async ({
  page,
}, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const chat = new ChatOptionsDriver({ page, missionControl });
  const commandReads = () => chat.commandReads();
  const composer = page.getByLabel('Message');

  await chat.signIn();
  await chat.control('start?state=running');
  await chat.control('offer');

  await page.goto(`/tasks/${chatThreadId}`);
  await new BriefingDriver({ page, missionControl }).listening();
  expect(await commandReads()).toBe(0);

  await composer.focus();
  await expect.poll(commandReads).toBe(1);

  await composer.blur();
  await composer.focus();
  await composer.fill('Try the batch size first');
  await composer.press('Enter');
  await expect.poll(async () => (await chat.received()).posted).toHaveLength(1);

  expect((await chat.received()).posted[0]).not.toHaveProperty('settings');
  expect(await commandReads()).toBe(1);

  await chat.control('offer?commands=clear');
  await expect.poll(commandReads).toBe(2);
});

test('the task page reads the chat again when its options change', async ({
  page,
}, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const chat = new ChatOptionsDriver({ page, missionControl });

  await chat.signIn();
  await chat.control('start?state=running');

  await page.goto(`/tasks/${chatThreadId}`);
  await expect(page.getByLabel('Message')).toBeVisible();
  await new BriefingDriver({ page, missionControl }).listening();
  const before = await chat.settledChatReads();

  await chat.control('offer');

  await expect.poll(() => chat.chatReads()).toBeGreaterThan(before);
});

test('the mission chat on the objective page reads the chat again when its options change', async ({
  page,
}, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const chat = new ChatOptionsDriver({ page, missionControl });
  const mission = new MissionPageDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });

  await chat.signIn();
  await objectives.connectGithub();
  await objectives.scenario('populated');
  await chat.control('start?state=running');
  await mission.setMission('running');
  await mission.setChat('running&chat=stub');

  await page.goto(missionEpicPath);
  await expect(page.getByLabel('Message')).toBeVisible();
  await new BriefingDriver({ page, missionControl }).listening();
  const before = await chat.settledChatReads();

  await chat.control('offer');

  await expect.poll(() => chat.chatReads()).toBeGreaterThan(before);
});
