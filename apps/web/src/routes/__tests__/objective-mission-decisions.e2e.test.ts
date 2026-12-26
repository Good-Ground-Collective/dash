import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  boundaryQuestionId,
  MissionDecisionsDriver,
  mockupsQuestionId,
  policyQuestionId,
} from './support/objectives/mission/mission-decisions-driver.ts';
import { MissionPageDriver } from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let decisions: MissionDecisionsDriver;
let mission: MissionPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  decisions = new MissionDecisionsDriver({ page, missionControl });
  mission = new MissionPageDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('with nothing waiting the panel is collapsed to its heading and a 0, with no chip', async () => {
  await page.setViewportSize(phone);
  await decisions.showNone();

  await expect(decisions.heading()).toBeVisible();
  await expect(decisions.count()).toHaveText('0');
  await expect(decisions.disclosure()).not.toHaveAttribute('open');
  await expect(decisions.rows()).toHaveCount(0);
  await expect(decisions.chip()).toHaveCount(0);
  await page.setViewportSize(desktop);
});

test('the panel sits between Progress and Waves and lists the chat’s and its subagents’ questions', async () => {
  await decisions.show({ subagent: true });

  await expect(mission.sidebar().getByRole('heading', { level: 2 })).toHaveText(
    ['Decisions', 'Waves', 'This mission'],
  );
  const progress = await mission
    .sidebar()
    .locator('[data-part="objective-progress"]')
    .boundingBox();
  const panel = await decisions.panel().boundingBox();
  expect(panel?.y ?? 0).toBeGreaterThan(progress?.y ?? 0);
  await expect(decisions.count()).toHaveText('3');
  await expect(decisions.rows()).toHaveCount(3);
  await expect(decisions.row(boundaryQuestionId)).toContainText(
    'Merge #64 now',
  );
  await expect(decisions.chip()).toBeHidden();

  const meta = decisions
    .row(policyQuestionId)
    .locator('[data-part="mission-decision-meta"]');
  await expect(meta).toHaveCSS('justify-content', 'space-between');
  await expect(meta).toContainText('Policy file');
});

test('a question Needs you does not hold yet still says what was asked', async () => {
  await decisions.showUnheld();

  await expect(decisions.rows()).toHaveCount(2);
  await expect(decisions.row(mockupsQuestionId)).toContainText(
    'Which layout should the Benches page use for sessions?',
  );
  await expect(decisions.row(policyQuestionId)).toContainText(
    'Call it .github/merge-policy.yml?',
  );
});

test('Open shows the artifact’s modal, and Answer goes to the chat’s card and its first option', async () => {
  await decisions.show();
  const open = decisions
    .row(mockupsQuestionId)
    .getByRole('button', { name: 'Open' });
  const dialog = page.locator('[data-part="studio-dialog"]');

  await open.click();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/objectives\/E_passkeys\?tab=mission$/u);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();

  await decisions
    .row(policyQuestionId)
    .getByRole('button', { name: 'Answer' })
    .click();

  const option = decisions
    .card(policyQuestionId)
    .locator('[data-part="question-option"]')
    .first();
  await expect(option).toBeFocused();
  await expect(option).toBeInViewport({ ratio: 1 });
  expect(await decisions.uncovered(option)).toBe(true);
});

test('an answer in the modal, the chat or Needs you removes its row without a reload', async () => {
  await decisions.show({ subagent: true });
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });

  await decisions
    .row(mockupsQuestionId)
    .getByRole('button', { name: 'Open' })
    .click();
  await page
    .locator('[data-part="studio-decision-option"]')
    .filter({ hasText: 'Dense table' })
    .click();
  await expect(decisions.row(mockupsQuestionId)).toHaveCount(0);

  const card = decisions.card(policyQuestionId);
  await card.getByRole('button', { name: /Yes/u }).click();
  await card.getByRole('button', { name: /^Send/u }).click();
  await expect(decisions.row(policyQuestionId)).toHaveCount(0);

  await decisions
    .row(boundaryQuestionId)
    .getByRole('button', { name: 'Answer' })
    .click();
  await decisions.stack.option(/Merge now/u).click();
  await decisions.stack.send().click();

  await expect(decisions.rows()).toHaveCount(0);
  await expect(decisions.count()).toHaveText('0');
  await expect(decisions.disclosure()).not.toHaveAttribute('open');
  expect(await page.evaluate(() => 'stayedOnThisPage' in window)).toBe(true);
});

test('an answer from the terminal removes its row without a reload', async () => {
  await decisions.show();
  await expect(decisions.rows()).toHaveCount(2);

  await decisions.post(
    `needs-you/__stub/close?question=${policyQuestionId}&outcome=answered&answeredIn=terminal`,
  );

  await expect(decisions.row(policyQuestionId)).toHaveCount(0);
  await expect(decisions.rows()).toHaveCount(1);
});

test('on a phone a chip leads the tab and jumps to the panel’s heading', async () => {
  await page.setViewportSize(phone);
  await decisions.show();
  const chip = decisions.chip();

  await expect(chip).toHaveText('2 decisions waiting');
  await TapTargets.expectTallEnough(chip);
  const top = await chip.boundingBox();
  const strip = await mission.strip().boundingBox();
  expect(top?.y ?? 0).toBeLessThan(strip?.y ?? 0);
  const before = await decisions.heading().boundingBox();

  await chip.click();

  await expect(decisions.heading()).toBeFocused();
  await expect(decisions.heading()).toBeInViewport({ ratio: 1 });
  expect(await decisions.uncovered(decisions.heading())).toBe(true);
  const after = await decisions.heading().boundingBox();
  expect(after?.y ?? 0).toBeLessThan(before?.y ?? 0);
  expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);

  await decisions
    .row(mockupsQuestionId)
    .getByRole('button', { name: 'Open' })
    .click();
  await expect(
    page.getByRole('dialog', {
      name: 'Sheet: Which layout should the Benches page use?',
    }),
  ).toBeVisible();
  await page.setViewportSize(desktop);
});

test('on a phone Answer brings the card’s first option clear of the top bar', async () => {
  await page.setViewportSize(phone);
  await decisions.show();

  await decisions
    .row(policyQuestionId)
    .getByRole('button', { name: 'Answer' })
    .click();

  const option = decisions
    .card(policyQuestionId)
    .locator('[data-part="question-option"]')
    .first();
  await expect(option).toBeFocused();
  await expect(option).toBeInViewport({ ratio: 1 });
  expect(await decisions.uncovered(option)).toBe(true);
  await page.setViewportSize(desktop);
});
