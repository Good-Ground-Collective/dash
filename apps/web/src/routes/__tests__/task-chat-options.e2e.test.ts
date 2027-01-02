import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { chatThreadId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const receivedSchema = z.object({
  commandReads: z.number(),
  posted: z.array(z.record(z.string(), z.unknown())),
});

test('commands are read on the box’s first focus and on a change, and a message with no pick posts no settings', async ({
  page,
}, testInfo) => {
  const { missionControlUrl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const control = async (path: string) => {
    await page.request.post(
      `${missionControlUrl}/api/tasks/__stub/chat/${path}`,
    );
  };
  const received = async () => {
    const response = await page.request.get(
      `${missionControlUrl}/api/tasks/__stub/chat/received`,
    );
    return receivedSchema.parse(await response.json());
  };
  const commandReads = async () => (await received()).commandReads;
  await page.request.post(`${missionControlUrl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControlUrl}/api/auth/__stub/sign-in`);
  await control('start?state=running');
  await control('offer');
  await page.goto(`/tasks/${chatThreadId}`);
  await new BriefingDriver({
    page,
    missionControl: missionControlUrl,
  }).listening();
  const composer = page.getByLabel('Message');
  expect(await commandReads()).toBe(0);

  await composer.focus();
  await expect.poll(commandReads).toBe(1);
  await composer.blur();
  await composer.focus();
  await composer.fill('Try the batch size first');
  await composer.press('Enter');
  await expect.poll(async () => (await received()).posted).toHaveLength(1);

  expect((await received()).posted[0]).not.toHaveProperty('settings');
  expect(await commandReads()).toBe(1);

  await control('offer?commands=clear');
  await expect.poll(commandReads).toBe(2);
});
