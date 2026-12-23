import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const tokenListSchema = z.object({
  tokens: z.array(
    z.object({
      label: z.string(),
      lentTo: z.array(z.object({ pinned: z.boolean() })),
    }),
  ),
});

const profileId = 'a0000000-0000-4000-8000-000000000001';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The Claude tokens section of an agent's page. */
class AgentClaudeTokens {
  /** An agent with one token per meter state lent to it, and its page open. */
  static async open(): Promise<void> {
    const reply = await page.request.post(
      `${missionControl}/api/agent-profiles`,
      { data: { name: 'Night shift' } },
    );
    expect(reply.status()).toBe(201);
    await page.request.post(
      `${missionControl}/api/claude-tokens/__stub/scenario?name=readings&agentProfileId=${profileId}`,
    );
    await page.goto(`/settings/agents/${profileId}`);
    await page.waitForLoadState('networkidle');
  }

  static row(label: string): Locator {
    return page
      .getByRole('region', { name: 'Claude tokens' })
      .getByRole('listitem', { name: label, exact: true });
  }

  static meter(label: string): Locator {
    return AgentClaudeTokens.row(label).getByRole('meter');
  }

  static lend(label: string): Locator {
    return page.getByRole('switch', { name: `Lend ${label}`, exact: true });
  }

  static button(name: string): Locator {
    return page.getByRole('button', { name, exact: true });
  }

  static async loans(): Promise<{ label: string; pinned: boolean }[]> {
    const reply = await page.request.get(`${missionControl}/api/claude-tokens`);
    const { tokens } = tokenListSchema.parse(await reply.json());
    return tokens.flatMap(({ label, lentTo }) =>
      lentTo.map(({ pinned }) => ({ label, pinned })),
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('tokens are lent and taken back', async () => {
  await AgentClaudeTokens.open();
  await expect(AgentClaudeTokens.row('Forty')).toContainText('…aa40');

  await AgentClaudeTokens.lend('Forty').click();

  await expect(AgentClaudeTokens.lend('Forty')).not.toBeChecked();
  await expect(AgentClaudeTokens.meter('Forty')).toHaveCount(0);
  expect(await AgentClaudeTokens.loans()).not.toContainEqual(
    expect.objectContaining({ label: 'Forty' }),
  );

  await AgentClaudeTokens.lend('Forty').click();

  await expect(AgentClaudeTokens.lend('Forty')).toBeChecked();
  await expect(AgentClaudeTokens.meter('Forty')).toBeVisible();
});

test('one token at a time is pinned, and it can be unpinned', async () => {
  await AgentClaudeTokens.open();
  const forty = AgentClaudeTokens.row('Forty');
  const eighty = AgentClaudeTokens.row('Eighty');
  await AgentClaudeTokens.lend('Forty').click();
  await expect(AgentClaudeTokens.lend('Forty')).not.toBeChecked();

  await AgentClaudeTokens.button('Pin Forty').click();
  await expect(forty).toContainText('Pinned');
  await expect(AgentClaudeTokens.lend('Forty')).toBeChecked();

  await AgentClaudeTokens.button('Pin Eighty').click();
  await expect(eighty).toContainText('Pinned');
  await expect(forty).not.toContainText('Pinned');
  expect(
    (await AgentClaudeTokens.loans()).filter(({ pinned }) => pinned),
  ).toEqual([{ label: 'Eighty', pinned: true }]);

  await AgentClaudeTokens.button('Unpin Eighty').click();
  await expect(eighty).not.toContainText('Pinned');
  await expect(AgentClaudeTokens.lend('Eighty')).toBeChecked();
  expect(await AgentClaudeTokens.loans()).toContainEqual({
    label: 'Eighty',
    pinned: false,
  });
});

test('a broken token says so and can’t be pinned', async () => {
  await AgentClaudeTokens.open();

  await expect(AgentClaudeTokens.row('Revoked')).toContainText('Broken');
  await expect(AgentClaudeTokens.button('Pin Revoked')).toBeDisabled();
});

test('each lent token’s meter shows its 5-hour reading', async () => {
  await AgentClaudeTokens.open();

  for (const [label, percent, tone] of [
    ['Forty', '40', 'ok'],
    ['Eighty', '80', 'warn'],
    ['Ninety five', '95', 'bad'],
    ['Rejected', '50', 'bad'],
    ['Reset', '0', 'ok'],
  ] as const) {
    await expect(AgentClaudeTokens.meter(label)).toHaveAttribute(
      'aria-valuenow',
      percent,
    );
    await expect(
      AgentClaudeTokens.row(label).locator('[data-tone]'),
    ).toHaveAttribute('data-tone', tone);
  }
  await expect(AgentClaudeTokens.row('Forty')).toContainText(/Resets \d/u);
  await expect(AgentClaudeTokens.row('Reset')).not.toContainText('Resets');
  await expect(AgentClaudeTokens.meter('Unread')).toHaveCount(0);
  await expect(AgentClaudeTokens.meter('Revoked')).toHaveCount(0);
});

test('a new reading shows without a reload', async () => {
  await AgentClaudeTokens.open();
  await expect(AgentClaudeTokens.meter('Forty')).toHaveAttribute(
    'aria-valuenow',
    '40',
  );

  await page.request.post(
    `${missionControl}/api/claude-tokens/__stub/reading?lastFour=aa40&utilization=0.77`,
  );

  await expect(AgentClaudeTokens.meter('Forty')).toHaveAttribute(
    'aria-valuenow',
    '77',
  );
});

test('at 390 px the section doesn’t scroll sideways', async () => {
  await page.setViewportSize({ width: 390, height: 844 });

  await AgentClaudeTokens.open();

  await expect(AgentClaudeTokens.meter('Forty')).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
