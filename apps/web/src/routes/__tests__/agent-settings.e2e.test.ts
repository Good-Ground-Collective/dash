import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const profileSchema = z.object({
  persona: z.string(),
  personaEnabled: z.boolean(),
  plugins: z.array(z.string()),
  benches: z.array(z.object({ benchName: z.string(), isDefault: z.boolean() })),
  archivedAt: z.string().nullable(),
});

const profileId = 'a0000000-0000-4000-8000-000000000001';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The agent pages as the person sees them. */
class AgentSettings {
  static async open(path: string): Promise<void> {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }

  static async create(name: string): Promise<void> {
    await page.getByRole('button', { name: 'New agent' }).click();
    await page.getByLabel('Name').fill(name);
    await page.getByRole('button', { name: 'Create agent' }).click();
  }

  static async seed(name: string): Promise<void> {
    const reply = await page.request.post(
      `${missionControl}/api/agent-profiles`,
      { data: { name, plugins: ['local-notes@scratch'] } },
    );
    expect(reply.status()).toBe(201);
  }

  static async saved(): Promise<z.infer<typeof profileSchema>> {
    const reply = await page.request.get(
      `${missionControl}/api/agent-profiles/${profileId}`,
    );
    return profileSchema.parse(await reply.json());
  }

  static bench(name: string): Locator {
    return page
      .getByRole('region', { name: 'Benches' })
      .getByRole('listitem', { name });
  }

  static toggle(name: string): Locator {
    return page.getByRole('switch', { name, exact: true });
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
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
  for (const [benchId, name] of [
    ['studio-mac', 'Studio Mac'],
    ['linux-box', 'Linux box'],
  ]) {
    await page.request.post(
      `${missionControl}/api/auth/service-accounts/create`,
      {
        data: {
          kind: 'bench',
          benchId,
          name,
          description: '',
          scopes: ['heartbeat:write'],
        },
      },
    );
  }
});

test('Agents is listed in Settings, and a new agent opens its page', async () => {
  await AgentSettings.open('/settings/benches');
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Agents' })
    .click();
  await expect(page.getByText('No agents')).toBeVisible();

  await AgentSettings.create('Night shift');

  await expect(page).toHaveURL(new RegExp(`/settings/agents/${profileId}$`));
  await expect(
    page.getByRole('heading', { name: 'Night shift', level: 1 }),
  ).toBeVisible();
});

test('a name already taken is refused', async () => {
  await AgentSettings.seed('Night shift');
  await AgentSettings.open('/settings/agents');

  await AgentSettings.create('night shift');

  await expect(page.getByRole('alert')).toContainText('already has an agent');
  await expect(page).toHaveURL(/\/settings\/agents(\?.*)?$/u);
});

test('the list shows each agent’s plugin count and default bench', async () => {
  await AgentSettings.seed('Night shift');
  await AgentSettings.open(`/settings/agents/${profileId}`);
  await AgentSettings.toggle('Assign Studio Mac').click();
  await expect(AgentSettings.bench('Studio Mac')).toContainText('Default');

  await AgentSettings.open('/settings/agents');

  const row = page.getByRole('link', { name: /Night shift/u });
  await expect(row).toContainText('1 plugin');
  await expect(row).toContainText('Studio Mac');
});

test('the name and persona are saved, and the persona switches off', async () => {
  await AgentSettings.seed('Night shift');
  await AgentSettings.open(`/settings/agents/${profileId}`);

  await page.getByLabel('Name').fill('Day shift');
  await page.getByRole('textbox', { name: 'Persona' }).fill('Be brief.\nAsk.');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('status')).toHaveText('Saved');
  await expect(
    page.getByRole('heading', { name: 'Day shift', level: 1 }),
  ).toBeVisible();
  expect((await AgentSettings.saved()).persona).toBe('Be brief.\nAsk.');

  await page.getByRole('textbox', { name: 'Persona' }).fill('Not saved yet');
  await AgentSettings.toggle('Use persona').click();

  await expect(AgentSettings.toggle('Use persona')).not.toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Persona' })).toHaveValue(
    'Not saved yet',
  );
  expect(await AgentSettings.saved()).toMatchObject({
    persona: 'Be brief.\nAsk.',
    personaEnabled: false,
  });
});

test('plugins the benches report and the selected ones toggle on and off', async () => {
  await AgentSettings.seed('Night shift');
  await AgentSettings.open(`/settings/agents/${profileId}`);
  const plugins = page.getByRole('region', { name: 'Plugins' });
  await expect(plugins.getByRole('switch')).toHaveCount(3);
  await expect(AgentSettings.toggle('local-notes@scratch')).toBeChecked();

  await AgentSettings.toggle('flight-rules@flight-rules').click();
  await expect(AgentSettings.toggle('flight-rules@flight-rules')).toBeChecked();
  await AgentSettings.toggle('local-notes@scratch').click();

  await expect(AgentSettings.toggle('local-notes@scratch')).toHaveCount(0);
  expect((await AgentSettings.saved()).plugins).toEqual([
    'flight-rules@flight-rules',
  ]);
});

test('benches are assigned, and one of them is made the default', async () => {
  await AgentSettings.seed('Night shift');
  await AgentSettings.open(`/settings/agents/${profileId}`);
  const studio = AgentSettings.bench('Studio Mac');
  const linux = AgentSettings.bench('Linux box');

  await AgentSettings.toggle('Assign Studio Mac').click();
  await expect(studio).toContainText('Default');
  await AgentSettings.toggle('Assign Linux box').click();
  await linux.getByRole('button', { name: 'Make default' }).click();

  await expect(linux).toContainText('Default');
  await expect(
    studio.getByRole('button', { name: 'Make default' }),
  ).toBeVisible();
  expect((await AgentSettings.saved()).benches).toEqual(
    expect.arrayContaining([
      { benchName: 'Linux box', isDefault: true },
      { benchName: 'Studio Mac', isDefault: false },
    ]),
  );

  await AgentSettings.toggle('Assign Linux box').click();
  await expect(studio).toContainText('Default');

  const sandbox = AgentSettings.bench('Sandboxed container');
  await expect(sandbox).toContainText('Planned');
  await expect(sandbox.getByRole('button')).toHaveCount(0);
  await expect(sandbox.getByRole('switch')).toHaveCount(0);
});

test('archiving asks first, and moves the agent under Archived', async () => {
  await AgentSettings.seed('Night shift');
  await AgentSettings.open(`/settings/agents/${profileId}`);

  await page.getByRole('button', { name: 'Archive Night shift' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Cancel' })
    .click();
  expect((await AgentSettings.saved()).archivedAt).toBeNull();

  await page.getByRole('button', { name: 'Archive Night shift' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Unarchive Night shift' }),
  ).toBeVisible();

  await AgentSettings.open('/settings/agents');
  const row = page.getByRole('link', { name: /Night shift/u });
  await expect(row).toBeHidden();
  await page.locator('summary', { hasText: 'Archived' }).click();
  await row.click();

  await page.getByRole('button', { name: 'Unarchive Night shift' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Unarchive', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Archive Night shift' }),
  ).toBeVisible();
  expect((await AgentSettings.saved()).archivedAt).toBeNull();
});

test('an unknown id is a 404 page', async () => {
  for (const id of ['a0000000-0000-4000-8000-000000000999', 'nobody']) {
    const response = await page.goto(`/settings/agents/${id}`);

    expect(response?.status()).toBe(404);
    await expect(
      page.getByText('That agent isn’t in this workspace'),
    ).toBeVisible();
  }
});

test('at 390 px neither page scrolls sideways', async () => {
  const name = 'Nightshiftreviewerforthesyntheticengineeringplatform';
  await AgentSettings.seed(name);
  await page.setViewportSize({ width: 390, height: 844 });

  await AgentSettings.open('/settings/agents');
  await expect(page.getByRole('link', { name: /Nightshift/u })).toBeVisible();
  expect(await AgentSettings.overflow()).toBeLessThanOrEqual(0);

  await AgentSettings.open(`/settings/agents/${profileId}`);
  await AgentSettings.toggle('Assign Studio Mac').click();
  await expect(AgentSettings.bench('Studio Mac')).toContainText('Default');
  expect(await AgentSettings.overflow()).toBeLessThanOrEqual(0);
});
