import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ActivityDriver } from './support/objectives/activity/activity-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { OverviewPageDriver } from './support/objectives/overview/overview-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const overview = '/objectives/PVT_launch';
const statusPage = 'A status page anyone can read during an outage';
const crossRepositoryBlockedLabel =
  'Blocked by acme-platform-engineering/identity-and-access-gateway-service#1228 and 2 more';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let events: BriefingDriver;
let objectives: ObjectivesPageDriver;
let activity: ActivityDriver;
let view: OverviewPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  events = new BriefingDriver({ page, missionControl });
  activity = new ActivityDriver({ page, missionControl });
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
  await objectives.scenario('overview');
});

test('with tickets stuck and nothing waiting, Needs attention is listed alone', async () => {
  await view.pickAttention('listed');
  await page.goto(overview);

  await expect(view.attention().getByRole('listitem')).toHaveCount(4);
  await expect(view.waiting()).toHaveCount(0);
  await expect(page.getByText('Waiting on you')).toHaveCount(0);
});

test('Needs attention lists each stuck ticket with a pill per reason and Open, under Waiting on you', async () => {
  await activity.pick('published');
  await view.pickAttention('listed');
  await page.goto(overview);

  const list = view.attention();
  const rows = list.getByRole('listitem');
  await expect(list.locator('h2 .pill')).toHaveText('4');
  await expect(rows.locator('.ticket')).toHaveText([
    '#310 Rate-limit sign-in attempts',
    '#312 Explain a refused passkey',
    '#313 Hash recovery codes',
    '#311 Show a passkey nickname',
  ]);
  await expect(rows.locator('.epic').first()).toHaveText(
    'Sign-in with passkeys',
  );
  await expect(list.locator('.reasons .pill')).toHaveText([
    'Blocked by #1228',
    '3 days overdue',
    crossRepositoryBlockedLabel,
    '1 day overdue',
    'Idle 4 working days',
  ]);
  const tones = await list
    .locator('.reasons .pill')
    .evaluateAll((pills) =>
      pills.map((pill) => pill.getAttribute('data-tone')),
    );
  expect(tones).toEqual(['bad', 'warn', 'bad', 'warn', 'muted']);
  const open = rows.first().getByRole('link', { name: /^Open #310/u });
  await expect(open).toHaveText('Open');
  await expect(open).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/issues/310',
  );
  await expect(
    page.getByRole('link', { name: /^Overview 5 in total$/u }),
  ).toBeVisible();

  const waiting = await view.boxOf(view.waiting());
  expect((await view.boxOf(list)).y).toBeGreaterThan(
    waiting.y + waiting.height,
  );
  const epic = await view.boxOf(rows.first().locator('.epic'));
  const pill = await view.boxOf(rows.first().locator('.pill').first());
  expect(pill.y).toBeGreaterThan(epic.y + epic.height - 1);
  expect(pill.x).toBeLessThan((await view.boxOf(open)).x);
});

test('at 390 px a long reason pill wraps inside its row, clear of Open', async () => {
  await view.pickAttention('listed');
  await page.setViewportSize(phone);
  await page.goto(overview);

  const row = view.attention().getByRole('listitem').nth(1);
  const crossRepositoryPill = row.getByText(crossRepositoryBlockedLabel);
  await expect(crossRepositoryPill).toBeVisible();
  expect(await view.sideways()).toBeLessThanOrEqual(0);
  const rowBox = await view.boxOf(row);
  const pill = await view.boxOf(crossRepositoryPill);
  const open = await view.boxOf(row.getByRole('link', { name: /^Open #312/u }));
  expect(pill.x).toBeGreaterThanOrEqual(rowBox.x);
  expect(pill.x + pill.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
  expect(pill.x + pill.width).toBeLessThanOrEqual(open.x);
  await page.setViewportSize(desktop);
});

test('the incomplete notice sits under the list, and nowhere else', async () => {
  await view.pickAttention('listed');
  await page.goto(overview);

  await expect(view.notices()).toHaveText([
    `Dash has read 50 tickets in ${statusPage}, so this list may be incomplete`,
  ]);
  const last = view.attention().getByRole('listitem').last();
  const above = await view.boxOf(last);
  expect((await view.boxOf(view.notices())).y).toBeGreaterThan(
    above.y + above.height,
  );
  await expect(view.attention().getByRole('status')).toHaveCount(1);
});

test('a sync brings Needs attention onto the open page', async () => {
  await page.goto(overview);
  await events.listening();
  await expect(view.attention()).toHaveCount(0);

  await view.pickAttention('listed');
  await page.request.post(`${missionControl}/objectives/__stub/synced`);

  await expect(view.attention().getByRole('listitem')).toHaveCount(4);
});

test('a failed attention read leaves the section out and keeps the rest', async () => {
  await objectives.scenario('overview-truncated');
  await view.pickAttention('failing');
  await page.goto(overview);

  await expect(view.rows()).toHaveCount(5);
  await expect(view.attention()).toHaveCount(0);
  await expect(view.notices()).toHaveCount(1);
});
