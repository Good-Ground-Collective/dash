import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;
let objectives: ObjectivesPageDriver;

/** An objective's Research section as the person sees it, and the stub's control over what Mission Control says. */
class Research {
  static section(): Locator {
    return page.getByRole('region', { name: 'Research', exact: true });
  }

  static threads(): Locator {
    return Research.section().getByRole('list', { name: 'Research threads' });
  }

  static async open(objectiveId: string): Promise<void> {
    await page.goto(`/objectives/${objectiveId}?tab=work`);
    await briefing.listening();
  }

  static async ask(question: string): Promise<void> {
    const section = Research.section();
    await section.getByRole('button', { name: 'Research this' }).click();
    await section.getByLabel('Question').fill(question);
    await section.getByRole('button', { name: 'Ask', exact: true }).click();
  }

  static async advanceLatest(state: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/tasks/__stub/advance-latest?state=${state}`,
    );
  }

  static async setDefaultBench(benchId: string | null): Promise<void> {
    const query = benchId === null ? '' : `?benchId=${benchId}`;
    await page.request.post(
      `${missionControl}/api/tasks/__stub/default-bench${query}`,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('an objective with no research says so and offers Research this, with the box closed', async () => {
  await Research.open('E_passkeys');

  const section = Research.section();
  await expect(section).toContainText('No research on this yet.');
  const button = section.getByRole('button', { name: 'Research this' });
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(section.getByLabel('Question')).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(section.getByLabel('Question')).toBeVisible();
});

test('a refused question keeps what was typed and says why', async () => {
  await Research.setDefaultBench(null);
  await Research.open('E_passkeys');

  await Research.ask('Which passkey library fits?');

  const section = Research.section();
  await expect(section.getByRole('alert')).toContainText('Choose a bench');
  await expect(section.getByLabel('Question')).toHaveValue(
    'Which passkey library fits?',
  );
  await expect(page).toHaveURL(/\/objectives\/E_passkeys\?tab=work$/u);

  await Research.setDefaultBench('30000000-0000-4000-8000-000000000001');
});

test('without JavaScript the box opens and a refused question comes back to the Work tab', async ({
  browser,
  baseURL,
}) => {
  await Research.setDefaultBench(null);
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const plain = await context.newPage();
  await plain.goto('/objectives/E_passkeys?tab=work');
  const section = plain.getByRole('region', { name: 'Research', exact: true });

  await section.getByRole('button', { name: 'Research this' }).click();
  await section.getByLabel('Question').fill('Which passkey library fits?');
  await section.getByRole('button', { name: 'Ask', exact: true }).click();

  await expect(section.getByRole('alert')).toContainText('Choose a bench');
  await expect(section.getByLabel('Question')).toHaveValue(
    'Which passkey library fits?',
  );
  await expect(plain.getByRole('link', { name: /^Work/u })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await context.close();
  await Research.setDefaultBench('30000000-0000-4000-8000-000000000001');
});

test('asking starts a linked task and opens its thread', async () => {
  await Research.open('E_passkeys');

  await Research.ask('Which passkey library fits?');

  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/u);
  await expect(
    page.getByRole('heading', {
      name: 'Which passkey library fits?',
      level: 1,
    }),
  ).toBeVisible();
});

test('the objective lists the linked thread, and no other objective does', async () => {
  await Research.open('E_passkeys');

  const row = Research.threads().getByRole('listitem');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Which passkey library fits?');
  await expect(row).toContainText('Queued');
  await expect(
    row.getByRole('link', { name: /Which passkey/u }),
  ).toHaveAttribute('href', /^\/tasks\/[0-9a-f-]{36}$/u);

  await Research.open('PVT_launch');
  await expect(Research.section()).toContainText('No research on this yet.');
});

test('the list follows the thread without a reload and links the answer once done', async () => {
  await Research.open('E_passkeys');
  await page.evaluate(() => {
    document.documentElement.dataset['researchMarker'] = 'kept';
  });
  const row = Research.threads().getByRole('listitem');

  await Research.advanceLatest('running');
  await expect(row).toContainText('Running');

  await Research.advanceLatest('done');
  await expect(row).toContainText('Done');
  await expect(
    row.getByRole('link', { name: 'Open the answer' }),
  ).toHaveAttribute('href', /^\/artifacts\/artifact-/u);
  expect(
    await page.evaluate(
      () => document.documentElement.dataset['researchMarker'],
    ),
  ).toBe('kept');
});
