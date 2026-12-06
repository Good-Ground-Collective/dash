import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const epicPath = missionEpicPath;
const boundaryQuestionId = 'c0000000-0000-4000-8000-000000000020';

test.describe.configure({ mode: 'serial' });

let page: Page;
let events: BriefingDriver;
let stack: QuestionStackDriver;
let mission: MissionPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  events = new BriefingDriver({ page, missionControl });
  stack = new QuestionStackDriver({ page, missionControl, briefing: events });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('an epic no mission has run over shows no panel and the rest of the page as before', async () => {
  await mission.setMission('none');
  await page.goto(epicPath);

  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign-in with passkeys' }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Work' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Artifacts' })).toBeVisible();
  await expect(mission.panel()).toHaveCount(0);
  await expect(page.locator('[data-slot="mission"]')).toBeHidden();
});

test('a mission shows its state, session, waves, buckets and next actions above Artifacts', async () => {
  await mission.setMission('running');
  await page.goto(epicPath);

  const region = mission.region();
  await expect(region).toContainText('Running');
  await expect(region).toContainText('Epic #41 Sync queue');
  await expect(region).toContainText('Claude Code');
  await expect(region).toContainText(/reported 1 minute ago/u);

  const waves = region
    .getByRole('list', { name: 'Waves' })
    .getByRole('listitem');
  await expect(waves).toHaveCount(3);
  await expect(waves.nth(0)).toContainText('Wave 0');
  await expect(waves.nth(0)).toContainText('Done');
  await expect(waves.nth(1)).toContainText('Now');
  await expect(waves.nth(1)).toContainText('3 in review');
  await expect(waves.nth(2)).toContainText('Blocked');

  await expect(
    region
      .getByRole('list', { name: 'Tickets by state' })
      .getByRole('listitem'),
  ).toHaveText([
    /1\s*Startable/u,
    /1\s*In flight/u,
    /1\s*Mergeable/u,
    /1\s*Waiting on you/u,
    /1\s*Blocked/u,
    /2\s*Done/u,
  ]);

  const next = region.getByRole('list', { name: 'Next, on its own' });
  await expect(next).toContainText('Merge #63');
  await expect(next).toContainText('Fix #46');
  await expect(next).toContainText('Start #47');

  const above = await region.boundingBox();
  const artifacts = await page
    .getByRole('region', { name: 'Artifacts' })
    .boundingBox();
  expect(above?.y ?? 0).toBeLessThan(artifacts?.y ?? 0);
});

test('the pull request table links each pull request and says the verdict and reasons in words', async () => {
  await mission.setMission('running');
  await page.goto(epicPath);

  const table = page.getByRole('table', { name: 'Pull requests' });
  await expect(table.getByRole('row')).toHaveCount(6);

  await expect(table.getByRole('columnheader')).toHaveText([
    'PR',
    'Verdict',
    'Ticket',
    'Why',
  ]);
  const cells = table.locator('[data-pull="63"]').locator('> *');
  await expect(cells.nth(0)).toContainText('#63');
  await expect(cells.nth(1)).toHaveAttribute('class', /verdict/u);
  await expect(cells.nth(2)).toHaveAttribute('class', /ticket/u);
  await expect(cells.nth(3)).toHaveAttribute('class', /why/u);

  const mergeable = table.locator('[data-pull="63"]');
  await expect(mergeable.getByRole('link', { name: /^#63/u })).toHaveAttribute(
    'href',
    'https://github.com/orchard/sync/pull/63',
  );
  await expect(mergeable).toContainText('#44');
  await expect(mergeable).toContainText('Mergeable');
  await expect(mergeable).toContainText('Approved and green');

  const draft = table.locator('[data-pull="65"]');
  await expect(draft).toContainText('Draft');
  await expect(draft).toContainText('In flight');
  await expect(draft).toContainText('Checks failing');

  await expect(table.locator('[data-pull="58"]')).toContainText('Merged');
  await expect(table.locator('[data-pull="64"]')).toContainText(
    'Review not approved',
  );
});

test('a wave boundary question opens from Answer in the question stack and is answered there', async () => {
  await mission.setMission('waiting');
  await mission.setQuestions('boundary');
  await stack.post('answer-mode?mode=ok');
  await page.goto(epicPath);
  await events.listening();

  const region = mission.region();
  await expect(region).toContainText('Waiting on you');
  const callout = region.locator('[data-part="waiting-on-you"]');
  await expect(callout).toContainText('#45');
  await expect(callout).toContainText('Conflict rules for offline edits');

  await callout.getByRole('button', { name: 'Answer' }).click();

  await expect(stack.dialog()).toBeVisible();
  await expect(stack.dialog()).toContainText('Merge #64 now');
  await expect(stack.dialog()).toContainText('hold');
  await stack.option(/Merge now/u).click();
  await stack.send().click();

  await expect
    .poll(async () =>
      (await stack.received()).map(({ body }) => body.questionId),
    )
    .toEqual([boundaryQuestionId]);
  const [answer] = await stack.received();
  expect(answer?.body.answers[0]?.selected).toEqual(['Merge now']);
});

test('a mission with nothing of yours waiting has no Answer button', async () => {
  await mission.setQuestions('empty');
  await mission.setMission('waiting');
  await page.goto(epicPath);

  const callout = page.locator('[data-part="waiting-on-you"]');
  await expect(callout).toContainText('Conflict rules for offline edits');
  await expect(callout.getByRole('button', { name: 'Answer' })).toHaveCount(0);
});

test('the panel appears and changes on mission.updated without a reload', async () => {
  await mission.setMission('none');
  await page.goto(epicPath);
  await events.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  await expect(mission.panel()).toHaveCount(0);

  await mission.setMission('running');
  await mission.announceUpdate();
  await expect(mission.panel()).toContainText('Running');

  await mission.setMission('complete');
  await mission.announceUpdate();
  await expect(
    mission.panel().getByText('Complete', { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => 'stayedOnThisPage' in window),
    'the document was not reloaded',
  ).toBe(true);
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
]) {
  test(`at ${viewport.name} width the panel does not scroll sideways and its controls are 44 px tall`, async () => {
    await mission.setMission('waiting');
    await mission.setQuestions('boundary');
    await page.setViewportSize(viewport.size);
    await page.goto(epicPath);
    await events.listening();
    const answer = mission.region().getByRole('button', { name: 'Answer' });
    await expect(answer).toBeVisible();

    expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
    await TapTargets.expectTallEnough(answer);
    await TapTargets.expectTallEnough(
      mission.region().getByRole('link', { name: /^#64/u }),
    );
    await page.setViewportSize(desktop);
  });
}
