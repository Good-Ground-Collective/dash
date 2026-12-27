import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { settingsGroups } from '#lib/settings/settings-sections.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const headings = {
  '/settings/profile': 'Profile',
  '/settings/security': 'Security',
  '/settings/workspace': 'General',
  '/settings/workspace/members': 'Members',
  '/settings/workspace/invites': 'Invites',
  '/settings/integrations/github': 'GitHub',
  '/settings/watched-checks': 'Watched checks',
  '/settings/review-bots': 'Review bots',
  '/settings/ticket-links': 'Ticket links',
  '/settings/integrations/jira': 'Jira',
  '/settings/status-mapping': 'Status mapping',
  '/settings/agents': 'Agents',
  '/settings/service-accounts': 'Service accounts',
  '/settings/benches': 'Benches',
  '/settings/tasks': 'Tasks',
  '/settings/summaries': 'Session summaries',
  '/settings/claude-tokens': 'Claude tokens',
  '/settings/filtered-mentions': 'Filtered mentions',
  '/settings/needs-you-diagnostics': 'Needs you diagnostics',
  '/settings/briefings': 'Briefing spend',
} satisfies Record<string, string>;

let missionControl = '';

class SettingsPhone {
  static async signIn(page: Page): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  }

  static async scrollsSideways(page: Page): Promise<boolean> {
    return page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await SettingsPhone.signIn(page);
});

test('covers every settings section', () => {
  const hrefs = settingsGroups.flatMap((group) =>
    group.sections.map((section) => section.href),
  );

  expect(Object.keys(headings).toSorted()).toEqual(hrefs.toSorted());
});

for (const [href, title] of Object.entries(headings)) {
  test(`opens ${href} with its heading in the first screen`, async ({
    page,
  }) => {
    await page.goto(href);

    const heading = page.getByRole('heading', { name: title, level: 1 });
    await expect(heading).toBeVisible();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: /Section/ })).toBeVisible();
    expect(await SettingsPhone.scrollsSideways(page)).toBe(false);
  });
}

test('opens a full-screen sheet of sections with 44px targets and goes to the one chosen', async ({
  page,
}) => {
  await page.goto('/settings/profile');
  const picker = page.getByRole('button', { name: /Section/ });
  expect((await picker.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  await picker.click();

  const sheet = page.getByRole('dialog', { name: 'Settings sections' });
  await expect(sheet).toBeVisible();
  expect(await sheet.boundingBox()).toMatchObject({ width: 390, height: 844 });
  const link = sheet.getByRole('link', { name: 'Session summaries' });
  expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await SettingsPhone.scrollsSideways(page)).toBe(false);

  await link.click();

  await expect(
    page.getByRole('heading', { name: 'Session summaries', level: 1 }),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(picker).toContainText('Session summaries');
});

test('closes the sheet after history back', async ({ page }) => {
  await page.goto('/settings/profile');
  await page.getByRole('button', { name: /Section/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings sections' });
  await sheet.getByRole('link', { name: 'Session summaries' }).click();
  await expect(
    page.getByRole('heading', { name: 'Session summaries', level: 1 }),
  ).toBeVisible();
  await page.getByRole('button', { name: /Section/ }).click();
  await expect(sheet).toBeVisible();

  await page.goBack();

  await expect(
    page.getByRole('heading', { name: 'Profile', level: 1 }),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
});

test('hides an open sheet when the viewport widens to desktop', async ({
  page,
}) => {
  await page.goto('/settings/profile');
  await page.getByRole('button', { name: /Section/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings sections' });
  await expect(sheet).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 800 });

  await expect(sheet).toBeHidden();
});

test('keeps the sidebar on a desktop width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/settings/profile');

  await expect(
    page.getByRole('navigation', { name: 'Settings sections' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Section/ })).toBeHidden();
});
