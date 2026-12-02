import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let missionControl = '';

class Mentions {
  static async signIn(page: Page): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  }

  static async stub(page: Page, path: string): Promise<void> {
    await page.request.post(`${missionControl}${path}`);
  }

  static async openNeedsYou(page: Page, item: string): Promise<void> {
    await Mentions.stub(page, `/api/needs-you/__stub/open?item=${item}`);
  }

  static filtered(page: Page) {
    return page.getByRole('region', { name: 'Filtered mentions' });
  }

  static row(page: Page, text: string) {
    return Mentions.filtered(page)
      .getByRole('listitem')
      .filter({ hasText: text });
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

test('lists every judged mention with its verdict, shown or not', async ({
  page,
}) => {
  await Mentions.signIn(page);
  await page.goto('/settings/filtered-mentions');

  const shown = Mentions.row(page, 'Could you review the cart change');
  await expect(shown).toContainText('Shown');
  await expect(shown).toContainText(
    '93% likely to need you · urgency 4 of 5 · gpt-6-luna',
  );
  const hidden = Mentions.row(page, 'Thanks @ada-example');
  await expect(hidden).toContainText('Hidden');
  await expect(hidden).toContainText('8% likely to need you');
  await expect(
    hidden.getByRole('button', { name: 'Show anyway' }),
  ).toBeVisible();
  await expect(shown.getByRole('button', { name: 'Hide' })).toBeVisible();
});

test('shows a hidden mention anyway, hides a shown one, and keeps both choices across a reload', async ({
  page,
}) => {
  await Mentions.signIn(page);
  await page.goto('/settings/filtered-mentions');
  const hidden = Mentions.row(page, 'Thanks @ada-example');
  const shown = Mentions.row(page, 'Could you review the cart change');

  await hidden.getByRole('button', { name: 'Show anyway' }).click();
  await shown.getByRole('button', { name: 'Hide' }).click();

  await expect(hidden).toContainText('Shown by you');
  await expect(hidden.getByRole('button', { name: 'Hide' })).toBeVisible();
  await expect(shown).toContainText('Hidden by you');
  await page.reload();
  await expect(Mentions.row(page, 'Thanks @ada-example')).toContainText(
    'Shown by you',
  );
  await expect(
    Mentions.row(page, 'Could you review the cart change'),
  ).toContainText('Hidden by you');
});

test('holds at 390 px wide without scrolling sideways', async ({ page }) => {
  await Mentions.signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings/filtered-mentions');
  await expect(Mentions.row(page, 'Thanks @ada-example')).toBeVisible();

  expect(await Mentions.scrollsSideways(page)).toBe(false);
});

test('counts mention spend next to the briefing’s', async ({ page }) => {
  await Mentions.signIn(page);
  await page.goto('/settings/briefings');

  await expect(
    page.getByRole('region', { name: 'Mention spend' }),
  ).toContainText('Mentions: $0.42 of $5 this month');
});

test('says mentions are shown unchecked when the month’s budget is used up', async ({
  page,
}) => {
  await Mentions.signIn(page);
  await Mentions.stub(page, '/mentions/__stub/budget-used');
  await page.goto('/settings/briefings');

  await expect(page.getByRole('status')).toContainText(
    'The $5 mentions budget for the month is used up. Mentions that name you are shown without being checked until December.',
  );
});

test('says there is no OpenAI key when mentions cannot be judged', async ({
  page,
}) => {
  await Mentions.signIn(page);
  await Mentions.stub(page, '/mentions/__stub/unconfigured');
  await page.goto('/settings/briefings');

  await expect(page.getByRole('status')).toContainText(
    'this Dash has no key, so every mention that names you is shown',
  );
});

test('lists mentions in Needs you most urgent first, by who mentioned the person, with the excerpt and a link', async ({
  page,
}) => {
  await Mentions.signIn(page);
  await page.goto('/');
  await Mentions.openNeedsYou(page, 'mention-calm');
  await Mentions.openNeedsYou(page, 'mention-urgent');

  const rows = page
    .locator('section[aria-labelledby="needs-you-title"]')
    .locator('ul.rows > li');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Mentioned by Grace Example');
  await expect(rows.first()).toContainText(
    'Production checkout is failing. Can you approve the hotfix?',
  );
  await expect(rows.last()).toContainText('Mentioned by Linus Example');
  await expect(
    rows.first().getByRole('link', { name: 'Open on GitHub' }),
  ).toHaveAttribute(
    'href',
    'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
  );
  await expect(
    page.getByRole('button', { name: 'Needs you, 2 waiting' }),
  ).toBeVisible();
});

test('dismisses a mention from Needs you, which hides it in Filtered mentions for good', async ({
  page,
}) => {
  await Mentions.signIn(page);
  await page.goto('/');
  await Mentions.openNeedsYou(page, 'mention-urgent');
  const rows = page
    .locator('section[aria-labelledby="needs-you-title"]')
    .locator('ul.rows > li');
  await expect(rows).toHaveCount(1);

  await rows.first().getByRole('button', { name: 'Dismiss' }).click();

  await expect(rows).toHaveCount(0);
  await page.goto('/settings/filtered-mentions');
  await expect(
    Mentions.row(page, 'Could you review the cart change'),
  ).toContainText('Hidden by you');
});

test('holds the Needs you row at 390 px wide', async ({ page }) => {
  await Mentions.signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await Mentions.openNeedsYou(page, 'mention-urgent');
  await expect(page.getByText('Mentioned by Grace Example')).toBeVisible();

  expect(await Mentions.scrollsSideways(page)).toBe(false);
});
