import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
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

test('a running mission shows Running with the go-ahead time, and a stale one shows Stopped reporting until a new report arrives', async () => {
  await mission.setMission('running');
  await page.goto(epicPath);
  await expect(mission.panel()).toContainText('Running');
  await expect(mission.panel()).toContainText(/go-ahead given 2 hours ago/u);
  await expect(mission.panel()).not.toContainText('Stopped reporting');

  await mission.setMission('stale');
  await page.goto(epicPath);
  await expect(mission.panel()).toContainText('Stopped reporting');
  await expect(mission.panel()).toContainText(/reported 4 minutes ago/u);
  await expect(mission.panel()).toHaveAttribute('data-health', 'silent');

  await events.listening();
  await mission.setMission('running');
  await mission.announceUpdate();
  await expect(mission.panel()).not.toContainText('Stopped reporting');
  await expect(mission.panel()).toContainText('Running');
  await expect(mission.panel()).toContainText(/reported 1 minute ago/u);
});

test('the reported time ticks on its own and turns to Stopped reporting after three minutes', async ({
  browser,
  baseURL,
}) => {
  await mission.setMission('running');
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    storageState: await page.context().storageState(),
  });
  try {
    const ticking = await context.newPage();
    await ticking.clock.install({ time: new Date() });
    await ticking.goto(epicPath);
    const panel = ticking.locator('[data-part="objective-mission"]');
    await expect(panel).toContainText(/reported 1 minute ago/u);
    await ticking.clock.fastForward(60_000);
    await expect(panel).toContainText(/reported 2 minutes ago/u);
    await expect(panel).not.toContainText('Stopped reporting');

    await ticking.clock.fastForward(2 * 60_000);
    await expect(panel).toContainText(/reported 4 minutes ago/u);
    await expect(panel).toContainText('Stopped reporting');
  } finally {
    await context.close();
  }
});

test('Stop mission asks for confirmation inside the panel, then shows Stop requested and later Stop delivered', async () => {
  await mission.setMission('running');
  await page.goto(epicPath);
  const region = mission.region();
  const stop = region.locator('summary', { hasText: 'Stop mission' });

  await expect(stop).toBeVisible();
  await expect(stop).toHaveClass(/auth-button quiet small/u);
  await expect(page.getByText('Stop mission')).toHaveCount(1);
  await expect(region.getByText('Open pull requests are left')).toBeHidden();

  await stop.click();
  await expect(region.getByText('Open pull requests are left')).toBeVisible();
  await region.getByRole('button', { name: 'Cancel' }).click();
  await expect(region.getByText('Open pull requests are left')).toBeHidden();

  await stop.click();
  await region.getByRole('button', { name: 'Ask it to stop' }).click();
  await expect(region.getByRole('status')).toHaveText('Stop requested');
  await expect(stop).toHaveCount(0);

  await mission.deliverStop();
  await page.goto(epicPath);
  await expect(region.getByRole('status')).toHaveText('Stop delivered');
});

test('a refused stop shows an inline error and keeps the button', async () => {
  await mission.setMission('running');
  await page.goto(epicPath);
  const region = mission.region();
  await region.locator('summary', { hasText: 'Stop mission' }).click();
  await mission.setMission('complete');
  await region.getByRole('button', { name: 'Ask it to stop' }).click();

  await expect(region.getByRole('alert')).toContainText('already complete');
  await expect(region.getByText('Stop requested')).toHaveCount(0);
});

test('a complete mission has no Stop mission button', async () => {
  await mission.setMission('complete');
  await page.goto(epicPath);

  await expect(mission.region()).toContainText('Complete');
  await expect(page.getByText('Stop mission')).toHaveCount(0);
});

test('without JavaScript the disclosure opens and the form post asks for the stop', async ({
  browser,
  baseURL,
}) => {
  await mission.setMission('running');
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const plain = await context.newPage();
  await plain.goto(epicPath);
  await plain.locator('summary', { hasText: 'Stop mission' }).click();
  await expect(plain.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await plain.getByRole('button', { name: 'Ask it to stop' }).click();

  await expect(plain.getByRole('status')).toHaveText('Stop requested');
  await context.close();
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
]) {
  test(`at ${viewport.name} width the panel does not scroll sideways and its controls are 44 px tall`, async () => {
    await mission.setMission('unlisted');
    await mission.setQuestions('boundary');
    await page.setViewportSize(viewport.size);
    await page.goto(epicPath);
    await events.listening();
    const answer = mission.region().getByRole('button', { name: 'Answer' });
    await expect(answer).toBeVisible();

    expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
    await TapTargets.expectTallEnough(answer);
    if (viewport.name === 'phone') {
      const stop = mission.region().locator('summary', {
        hasText: 'Stop mission',
      });
      await TapTargets.expectTallEnough(stop);
      await stop.click();
      for (const name of ['Ask it to stop', 'Cancel']) {
        await TapTargets.expectTallEnough(
          mission.region().getByRole('button', { name }),
        );
      }
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
    }
    await TapTargets.expectTallEnough(
      mission.region().getByRole('link', { name: /^#64/u }),
    );
    await page.setViewportSize(desktop);
  });
}
