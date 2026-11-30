import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let missionControl = '';

class Summaries {
  static async signIn(page: Page): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  }

  static async stub(page: Page, name: string): Promise<void> {
    await page.request.post(`${missionControl}/summaries/__stub/${name}`);
  }

  static panel(page: Page) {
    return page.getByRole('region', { name: 'Session summaries' });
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

test('turns summaries on and back off, and keeps the choice across a reload', async ({
  page,
}) => {
  await Summaries.signIn(page);
  await page.goto('/settings/summaries');
  const panel = Summaries.panel(page);
  await expect(panel).toContainText('One-line summaries are off.');

  await panel.getByRole('button', { name: 'Turn on summaries' }).click();

  await expect(panel).toContainText('One-line summaries are on.');
  await expect(panel).toContainText('Summaries: $0.42 of $5 this month');
  await page.reload();
  await expect(panel).toContainText('One-line summaries are on.');

  await panel.getByRole('button', { name: 'Turn off summaries' }).click();

  await expect(panel).toContainText('One-line summaries are off.');
});

test('says why summaries stopped when the month’s budget is used up', async ({
  page,
}) => {
  await Summaries.signIn(page);
  await Summaries.stub(page, 'budget-used');
  await page.goto('/settings/summaries');
  const panel = Summaries.panel(page);

  await panel.getByRole('button', { name: 'Turn on summaries' }).click();

  await expect(panel.getByRole('status').last()).toContainText(
    'The $5 summaries budget for the month is used up. Summaries start again in December',
  );
});

test('says this Dash has no OpenAI key when summaries are on without one', async ({
  page,
}) => {
  await Summaries.signIn(page);
  await Summaries.stub(page, 'unconfigured');
  await page.goto('/settings/summaries');
  const panel = Summaries.panel(page);

  await panel.getByRole('button', { name: 'Turn on summaries' }).click();

  await expect(panel).toContainText('Summaries need an OpenAI key');
});

test('fits a phone with a tap target that is tall enough', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await Summaries.signIn(page);
  await Summaries.stub(page, 'budget-used');
  await page.goto('/settings/summaries');
  const panel = Summaries.panel(page);
  const toggle = panel.getByRole('button', { name: 'Turn on summaries' });

  await toggle.click();

  await expect(panel).toContainText('used up');
  expect(await Summaries.scrollsSideways(page)).toBe(false);
  const box = await panel
    .getByRole('button', { name: 'Turn off summaries' })
    .boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
});

test('is reachable from the settings sidebar', async ({ page }) => {
  await Summaries.signIn(page);
  await page.goto('/settings/profile');

  await page.getByRole('link', { name: 'Session summaries' }).click();

  await expect(
    page.getByRole('heading', { name: 'Session summaries', level: 1 }),
  ).toBeVisible();
});

test('shows the one-line summary on the Agents page only while summaries are on', async ({
  page,
}) => {
  await Summaries.signIn(page);
  await page.request.post(
    `${missionControl}/api/agents/__stub/scenario?name=several`,
  );
  const orchestrator = page
    .locator('li.session')
    .filter({ hasText: 'Claude Code · 7 subagents' });

  await page.goto('/agents');
  await expect(orchestrator).toContainText('The read side now lives in');

  await page.goto('/settings/summaries');
  await Summaries.panel(page)
    .getByRole('button', { name: 'Turn on summaries' })
    .click();
  await expect(Summaries.panel(page)).toContainText(
    'One-line summaries are on.',
  );
  await page.goto('/agents');

  await expect(orchestrator).toContainText(
    'Outbox relay split into stages; publish stage next',
  );
  await expect(orchestrator).not.toContainText('The read side now lives in');
});
