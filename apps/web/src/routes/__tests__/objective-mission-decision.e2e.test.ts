import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone } from './support/layout/tap-targets.ts';
import { QuestionStudioDriver } from './support/live/needs-you/question-studio-driver.ts';
import { MissionDialogDriver } from './support/objectives/mission/mission-dialog-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let decision: MissionDialogDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  decision = new MissionDialogDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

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

test('a note from a frame goes with the pressed option as the answer’s own text', async () => {
  await decision.show();
  await decision.open();
  const { studio } = decision;
  await studio.expectFrames();

  await studio
    .frame('A')
    .getByRole('button', { name: 'Propose a note' })
    .click();

  await expect(
    studio.rail().getByLabel('General note for juniper'),
  ).toHaveValue('Tighten the rows');
  await expect(studio.status()).toHaveCount(0);
  await decision.option('Dense table').click();
  await expect(decision.dialog()).toHaveCount(0);
  expect(await decision.answersReceived()).toEqual([
    [{ selected: ['Dense table'], other: 'Tighten the rows' }],
  ]);
});

test('on Studio’s own page a note from a frame fills the answer and not the general note', async () => {
  const { studio } = decision;
  await studio.open();
  await studio.expectFrames();

  await studio
    .frame('A')
    .getByRole('button', { name: 'Propose a note' })
    .click();

  await expect(
    studio.rail().locator('[data-part="question-other"] textarea'),
  ).toHaveValue('Tighten the rows');
  await expect(
    studio.rail().getByLabel('General note for juniper'),
  ).toHaveValue('');
});

test('a stream artifact card opens the dialog over the tab, and Escape returns focus to it', async () => {
  await decision.showArtifactCard();
  const link = decision.artifactLink();
  await expect(link).toHaveAttribute('href', /^\/questions\//u);

  await link.click();

  await expect(decision.dialog()).toBeVisible();
  await expect(page).toHaveURL(/\/objectives\/E_passkeys\?tab=mission$/u);
  await page.keyboard.press('Escape');
  await expect(decision.dialog()).toHaveCount(0);
  await expect(link).toBeFocused();
});

test('a phone opens the artifact sheet instead of the dialog', async () => {
  await decision.show();
  await page.setViewportSize(phone);

  await decision.opener().click();

  await expect(decision.studio.phoneSheet()).toBeVisible();
  await expect(decision.dialog()).toHaveCount(0);
});
