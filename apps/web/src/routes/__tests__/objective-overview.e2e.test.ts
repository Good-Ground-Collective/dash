import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ActivityDriver } from './support/objectives/activity/activity-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { OverviewPageDriver } from './support/objectives/overview/overview-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const overview = '/objectives/PVT_launch';
const statusPage = 'A status page anyone can read during an outage';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let events: BriefingDriver;
let objectives: ObjectivesPageDriver;
let activity: ActivityDriver;
let stack: QuestionStackDriver;
let view: OverviewPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  events = new BriefingDriver({ page, missionControl });
  activity = new ActivityDriver({ page, missionControl });
  stack = new QuestionStackDriver({ page, missionControl, briefing: events });
  objectives = new ObjectivesPageDriver({ page, missionControl });
  view = new OverviewPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('overview');
});

test.afterEach(async () => {
  await activity.pick('none');
  await view.pickAttention('none');
  await page.request.post(
    `${missionControl}/objectives/__stub/mission?name=none`,
  );
  await objectives.scenario('overview');
  await page.setViewportSize(desktop);
});

test('every epic is listed in the initiative’s order with its state, and the bars line up', async () => {
  await page.request.post(
    `${missionControl}/objectives/__stub/mission?name=initiative`,
  );
  await page.goto(overview);

  await expect(view.inSummaries('.title')).toHaveText([
    'Retire the legacy login',
    'Sign-in with passkeys',
    'Billing page',
    statusPage,
    'Native share sheet',
  ]);
  await expect(view.inSummaries('.state')).toHaveText([
    'Done',
    'Now',
    'Next',
    'Later',
    'Not broken down',
  ]);
  await expect(view.inSummaries('.ref')).toHaveText([
    '#13',
    '#10',
    '#11',
    '#12',
    '#14',
  ]);
  await expect(view.inSummaries('.count')).toHaveText([
    '5 of 5',
    '1 of 4',
    '0 of 3',
    '0 of 50',
    '0 of 0',
  ]);
  await expect(page.locator('[data-part="overview-current"]')).toHaveText(
    'Sign-in with passkeys · Wave 1',
  );

  for (const viewport of [desktop, phone]) {
    await page.setViewportSize(viewport);
    const bars = await Promise.all(
      (await view.inSummaries('.bar').all()).map((bar) => view.boxOf(bar)),
    );
    expect(new Set(bars.map(({ x }) => Math.round(x))).size).toBe(1);
    expect(new Set(bars.map(({ width }) => Math.round(width))).size).toBe(1);
    const whole = await view.boxOf(view.rows().first());
    const bar = bars[0]?.width ?? 0;
    expect(bar, `bar in a ${String(whole.width)}px row`).toBeGreaterThan(
      whole.width * 0.5,
    );
  }
});

test('a row opens to its tickets with a status each, then N more on the tracker', async () => {
  await page.goto(overview);
  const long = view.row('E_status');
  await expect(long.getByRole('listitem').first()).toBeHidden();

  await long.locator('summary').click();

  await expect(long.getByRole('listitem')).toHaveCount(25);
  await expect(long.getByRole('listitem').first()).toContainText('To do');
  const more = long.getByRole('link', {
    name: `25 more tickets in ${statusPage}, opens in the tracker`,
  });
  await expect(more).toHaveText('25 more');
  await expect(more).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/issues/12',
  );
});

test('the questions waiting are listed with an Answer button, and the Overview tab counts them', async () => {
  await activity.pick('asked-more');
  await stack.post('scenario?name=asks');
  await page.goto(overview);
  await events.listening();

  await expect(view.waiting().getByRole('listitem')).toHaveCount(2);
  await expect(
    page.getByRole('link', { name: /^Overview 2 in total$/u }),
  ).toBeVisible();
  const last = view.waiting().getByRole('listitem').last();
  const question = await view.boxOf(last.locator('.question'));
  const pill = await view.boxOf(last.getByText('Question', { exact: true }));
  const answer = await view.boxOf(last.getByRole('button', { name: 'Answer' }));
  expect(pill.y).toBeGreaterThan(question.y + question.height);
  expect(pill.x).toBeLessThan(answer.x);

  await last.getByRole('button', { name: 'Answer' }).click();

  await expect(stack.dialog()).toContainText('Which layout');
});

test('with nothing waiting there is no section or tab count, and Epics takes the width', async () => {
  await page.goto(overview);

  await expect(view.waiting()).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Overview', exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-slot="attention"]')).toBeEmpty();
  const card = await view.boxOf(
    page.locator('[data-part="objective-progress"]'),
  );
  expect((await view.boxOf(view.epics())).width).toBeGreaterThan(card.width);
});

test('a dashed notice says how many tickets Dash has read, only after a capped read', async () => {
  await page.goto(overview);
  await expect(view.rows()).toHaveCount(5);
  await expect(view.notices()).toHaveCount(0);

  await objectives.scenario('overview-truncated');
  await view.pickAttention('short');
  await page.reload();

  await expect(view.notices()).toHaveText([
    `Dash has read 50 tickets in ${statusPage}, so this list may be incomplete`,
  ]);
  await expect(view.notices()).toHaveCSS('border-top-style', 'dashed');
  await expect(view.attention()).toHaveCount(0);
});

test('an epic’s page lists its own tickets instead of epics', async () => {
  await page.goto('/objectives/E_passkeys');

  const tickets = page.getByRole('region', { name: 'Tickets' });
  await expect(tickets.getByRole('listitem')).toHaveCount(4);
  await expect(tickets.getByRole('listitem').first()).toContainText(
    'In Progress',
  );
  await expect(view.epics()).toHaveCount(0);
  await expect(view.rows()).toHaveCount(0);
});

test('at desktop width Epics sits left of Waiting on you, under the progress card', async () => {
  await activity.pick('published');
  await page.goto(overview);

  const card = await view.boxOf(
    page.locator('[data-part="objective-progress"]'),
  );
  const left = await view.boxOf(view.epics());
  const right = await view.boxOf(view.waiting());
  expect(left.y).toBeGreaterThan(card.y + card.height);
  expect(right.x).toBeGreaterThan(left.x + left.width);
  expect(Math.round(right.y)).toBe(Math.round(left.y));
});

test('at 390 px the right column comes first, nothing scrolls sideways and controls are 44 px', async () => {
  await activity.pick('published');
  await view.pickAttention('listed');
  await page.request.post(
    `${missionControl}/objectives/__stub/mission?name=initiative`,
  );
  await page.setViewportSize(phone);
  await page.goto(overview);
  await view.row('E_status').locator('summary').click();

  const first = await view.boxOf(view.waiting());
  const second = await view.boxOf(view.attention());
  expect(second.y).toBeGreaterThan(first.y + first.height);
  expect((await view.boxOf(view.epics())).y).toBeGreaterThan(
    second.y + second.height,
  );
  expect(await view.sideways()).toBeLessThanOrEqual(0);
  expect(await objectives.smallControls()).toEqual([]);
});
