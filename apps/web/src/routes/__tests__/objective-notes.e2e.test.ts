import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  NotesPageDriver,
  notesEpicPath,
} from './support/objectives/notes/notes-page-driver.ts';
import { notesClosedInitiativeId } from './support/objectives/notes/notes-stub-items.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const noteIds = {
  handoff: '30000000-0000-4000-8000-000000000001',
  toolingProblem: '30000000-0000-4000-8000-000000000002',
  promptProblem: '30000000-0000-4000-8000-000000000003',
  ownerInDash: '30000000-0000-4000-8000-000000000004',
  ownerInTerminal: '30000000-0000-4000-8000-000000000005',
  replaced: '30000000-0000-4000-8000-000000000006',
  observation: '30000000-0000-4000-8000-000000000007',
};

const arrivedText = 'Safari asks twice for a passkey';
const deleteWarning = 'This can’t be undone.';

test.describe.configure({ mode: 'serial' });

let page: Page;
let events: BriefingDriver;
let notes: NotesPageDriver;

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

for (const viewport of [
  { name: '1280', size: desktop },
  { name: '390', size: phone },
]) {
  const open = (path = notesEpicPath) =>
    notes.open({ path, size: viewport.size });

  test(`lists notes grouped by kind, each with its author, ticket and time, at ${viewport.name} pixels`, async () => {
    await open();

    await expect(notes.region().locator('h3[id^="notes-"]')).toHaveText([
      /^Decisions\s*3$/u,
      /^Problems\s*2$/u,
      /^Observations\s*1$/u,
      /^Handoffs\s*1$/u,
    ]);
    const observation = notes.note(noteIds.observation);
    await expect(observation).toContainText('Cold builds take four minutes');
    await expect(observation.locator('[data-part="note-author"]')).toHaveText(
      'otter on juniper',
    );
    await expect(
      observation.locator('[data-part="note-time"]'),
    ).toHaveAttribute('datetime', '2026-12-05T08:50:00.000Z');
    await expect(observation.locator('[data-part="note-time"]')).toHaveText(
      /\S/u,
    );
    await expect(observation.locator('[data-part="note-ticket"]')).toHaveText(
      'orchard/sync#41',
    );
    await expect(
      notes.note(noteIds.handoff).locator('[data-part="note-ticket"]'),
    ).toHaveCount(0);
  });

  test(`names the owner You with where they answered, and every other author by the agent, at ${viewport.name} pixels`, async () => {
    await open();

    const inDash = notes.note(noteIds.ownerInDash);
    await expect(inDash.locator('[data-part="note-author"]')).toHaveText('You');
    await expect(inDash.locator('[data-part="note-place"]')).toHaveText(
      'In Dash',
    );
    const inTerminal = notes.note(noteIds.ownerInTerminal);
    await expect(inTerminal.locator('[data-part="note-author"]')).toHaveText(
      'You',
    );
    await expect(inTerminal.locator('[data-part="note-place"]')).toHaveText(
      'In the terminal',
    );
    const byAgent = notes.note(noteIds.handoff);
    await expect(byAgent.locator('[data-part="note-author"]')).toHaveText(
      'otter on juniper',
    );
    await expect(byAgent.locator('[data-part="note-place"]')).toHaveCount(0);
  });

  test(`marks a replaced decision with what replaced it, and a problem as fixed or not, at ${viewport.name} pixels`, async () => {
    await open();

    const replaced = notes.note(noteIds.replaced);
    await expect(replaced.locator('[data-part="note-replaced"]')).toHaveText(
      'Replaced',
    );
    const replacement = replaced.locator('[data-part="note-replacement"]');
    await expect(replacement).toContainText('Replaced by: Passkeys only');
    await expect(replacement).toContainText('You · In Dash');
    await expect(
      notes.note(noteIds.ownerInDash).locator('[data-part="note-replaced"]'),
    ).toHaveCount(0);
    await expect(
      notes.note(noteIds.promptProblem).locator('[data-part="note-fixed"]'),
    ).toHaveText('Fixed');
    await expect(
      notes.note(noteIds.toolingProblem).locator('[data-part="note-fixed"]'),
    ).toHaveText('Not fixed');
  });

  test(`lists notes of a closed objective at ${viewport.name} pixels`, async () => {
    await open(`/objectives/${notesClosedInitiativeId}?tab=notes`);

    await expect(
      page.getByRole('heading', { level: 1, name: 'Private beta' }),
    ).toBeVisible();
    await expect(notes.group('decision')).toContainText(
      'The waitlist, in batches',
    );
    await expect(notes.region().locator('[data-note]')).toHaveCount(1);
  });

  test(`shows the new marker once at ${viewport.name} pixels`, async () => {
    const marked = page.waitForResponse((response) =>
      response.url().includes('markNotesSeen'),
    );
    await open();

    await expect(notes.region().locator('[data-part="note-new"]')).toHaveCount(
      2,
    );
    await expect(
      notes.note(noteIds.handoff).locator('[data-part="note-new"]'),
    ).toHaveText('New');
    expect((await marked).request().postData()).toContain('readAt');

    await page.goto(notesEpicPath);

    await expect(notes.region()).toContainText('Cold builds take four minutes');
    await expect(notes.region().locator('[data-part="note-new"]')).toHaveCount(
      0,
    );
  });

  test(`edits a note at ${viewport.name} pixels`, async () => {
    await open();

    const note = notes.note(noteIds.toolingProblem);
    await note.getByText('Edit', { exact: true }).click();
    await note.getByLabel('What broke').fill('The sign-in hook stalled');
    await note.getByRole('button', { name: 'Save' }).click();

    await expect(note).toContainText('The sign-in hook stalled');
    await expect(note).not.toContainText('The sign-in hook timed out');
    await page.reload();
    await expect(notes.note(noteIds.toolingProblem)).toContainText(
      'The sign-in hook stalled',
    );
  });

  test(`cancel keeps a note and confirm deletes it at ${viewport.name} pixels`, async () => {
    await open();

    const note = notes.note(noteIds.observation);
    await note.getByText('Delete', { exact: true }).click();
    await expect(note.getByText(deleteWarning)).toBeVisible();
    await note.getByRole('button', { name: 'Cancel' }).click();
    await expect(note).toBeVisible();
    await expect(note.getByText(deleteWarning)).toBeHidden();

    await note.getByText('Delete', { exact: true }).click();
    await note.getByRole('button', { name: 'Delete note' }).click();

    await expect(notes.note(noteIds.observation)).toHaveCount(0);
    await expect(notes.group('observation')).toHaveCount(0);
  });

  test(`filters problems by area and keeps it on reload at ${viewport.name} pixels`, async () => {
    await open();
    const problems = notes.group('problem').locator('[data-note]');
    await expect(problems).toHaveCount(2);

    await notes.region().getByLabel('Problem area').selectOption('prompt');

    await expect(page).toHaveURL(/\?tab=notes&area=prompt$/u);
    await expect(problems).toHaveCount(1);
    await expect(notes.note(noteIds.promptProblem)).toBeVisible();

    await page.reload();

    await expect(page).toHaveURL(/\?tab=notes&area=prompt$/u);
    await expect(problems).toHaveCount(1);
    await expect(notes.region().getByLabel('Problem area')).toHaveValue(
      'prompt',
    );
  });

  test(`updates on mission.notes-changed without a reload at ${viewport.name} pixels`, async () => {
    await open();
    await events.listening();
    await page.evaluate(() => {
      Object.assign(window, { stayedOnThisPage: true });
    });
    await expect(notes.region()).not.toContainText(arrivedText);

    await notes.announceArrival();

    await expect(notes.region()).toContainText(arrivedText);
    await expect(
      notes
        .group('observation')
        .locator('[data-note]')
        .first()
        .locator('[data-part="note-new"]'),
    ).toHaveText('New');
    expect(
      await page.evaluate(() => 'stayedOnThisPage' in window),
      'the document was not reloaded',
    ).toBe(true);
  });

  test(`ignores mission.notes-changed for another scope without a reload at ${viewport.name} pixels`, async () => {
    await open();
    await events.listening();
    await page.evaluate(() => {
      Object.assign(window, { stayedOnThisPage: true });
    });
    const reloads: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('__data.json')) reloads.push(request.url());
    });

    await notes.announceChangeIn({
      repository: 'orchard/sync',
      kind: 'epic',
      id: '99',
    });
    await notes.announceArrival();

    await expect(notes.region()).toContainText(arrivedText);
    expect(
      reloads,
      'only the epic’s own change reloaded the page',
    ).toHaveLength(1);
  });

  test(`shows a short error and keeps the page when the notes cannot be read at ${viewport.name} pixels`, async () => {
    await notes.open({
      path: notesEpicPath,
      size: viewport.size,
      notesUnavailable: true,
    });

    await expect(
      notes.region().locator('[data-part="notes-failed"]'),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sign-in with passkeys' }),
    ).toBeVisible();
  });

  test(`says why saving with every field blank changed nothing at ${viewport.name} pixels`, async () => {
    await open();

    const note = notes.note(noteIds.toolingProblem);
    await note.getByText('Edit', { exact: true }).click();
    for (const label of ['What broke', 'What was tried', 'Area']) {
      await note.getByLabel(label).fill('');
    }
    await note.getByRole('button', { name: 'Save' }).click();

    await expect(note.getByRole('alert')).toContainText('can’t clear a field');
    await expect(note).toContainText('The sign-in hook timed out');
  });

  test(`does not scroll sideways and has controls 44 px tall at ${viewport.name} pixels`, async () => {
    await open();

    expect(await notes.horizontalOverflow()).toBeLessThanOrEqual(0);
    const controls = notes.region().locator('summary, select, button');
    const count = await controls.count();
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      await TapTargets.expectTallEnough(controls.nth(index));
    }
  });
}

test('shows the new marker of notes the server sent when JavaScript is off', async ({
  browser,
  baseURL,
}) => {
  await notes.reset();
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const plain = await context.newPage();

  await plain.goto(notesEpicPath);

  await expect(
    plain.locator('[data-part="objective-notes"] [data-part="note-new"]'),
  ).toHaveCount(2);
  await context.close();
});
