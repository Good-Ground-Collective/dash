import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import {
  NotesPageDriver,
  notesEpicPath,
} from './support/objectives/notes/notes-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const toolingProblemId = '30000000-0000-4000-8000-000000000002';

test.describe.configure({ mode: 'serial' });

let page: Page;
let notes: NotesPageDriver;
let events: BriefingDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  notes = new NotesPageDriver({ page, missionControl });
  events = new BriefingDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

for (const javaScriptEnabled of [true, false]) {
  test(`filtering, editing and deleting stay on the Notes tab with JavaScript ${javaScriptEnabled ? 'on' : 'off'}`, async ({
    browser,
    baseURL,
  }) => {
    await notes.reset();
    const context = await browser.newContext({
      baseURL: baseURL ?? '',
      javaScriptEnabled,
      storageState: await page.context().storageState(),
    });
    const sent = await context.newPage();
    const current = sent.getByRole('link', { name: /^Notes/u });
    const note = sent.locator(`[data-note="${toolingProblemId}"]`);
    await sent.goto(notesEpicPath);

    if (javaScriptEnabled) {
      await notes.filterReady(sent);
    }
    await sent.getByLabel('Problem area').selectOption('tooling');
    if (!javaScriptEnabled) {
      await sent.getByRole('button', { name: 'Show', exact: true }).click();
    }
    await expect(sent).toHaveURL(/\?tab=notes&area=tooling$/u);
    await expect(current).toHaveAttribute('aria-current', 'page');

    await note.getByText('Edit', { exact: true }).click();
    await note.getByLabel('What broke').fill('The sign-in hook hung');
    await note.getByRole('button', { name: 'Save' }).click();
    await expect(note.locator('dl')).toContainText('The sign-in hook hung');
    await expect(current).toHaveAttribute('aria-current', 'page');

    await note.getByText('Delete', { exact: true }).click();
    await note.getByRole('button', { name: 'Delete note' }).click();
    await expect(note).toHaveCount(0);
    await expect(current).toHaveAttribute('aria-current', 'page');
    await context.close();
  });
}

test('a note that arrives while Overview shows updates the hidden Notes tab without a reload', async () => {
  await notes.reset();
  await page.goto(notesEpicPath.replace('tab=notes', 'tab=overview'));
  await events.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  const tab = page.getByRole('link', { name: /^Notes/u });
  await expect(tab).toHaveText(/^\s*Notes\s+7\s*in total\s*$/u);

  await notes.announceArrival();

  await expect(tab).toHaveText(/^\s*Notes\s+8\s*in total\s*$/u);
  await tab.click();
  await expect(notes.region()).toContainText('Safari asks twice for a passkey');
  expect(
    await page.evaluate(() => 'stayedOnThisPage' in window),
    'the document was not reloaded',
  ).toBe(true);
});
