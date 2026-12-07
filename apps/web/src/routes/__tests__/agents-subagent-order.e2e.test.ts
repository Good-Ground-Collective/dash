import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The orchestrator's subagent rows on the Agents page, in the order the person reads them. */
class Subagents {
  static session(): ReturnType<Page['locator']> {
    return page.locator('li.session', { hasText: 'studio-hooks' });
  }

  static rows(): ReturnType<Page['locator']> {
    return Subagents.session().locator('li.subagent');
  }

  static async order(): Promise<(string | null)[]> {
    return Subagents.rows().evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-agent-id')),
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  const briefing = new BriefingDriver({ page, missionControl });

  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/api/agents/__stub/scenario?name=several`,
  );

  await page.goto('/agents');
  await briefing.listening();
  await Subagents.session()
    .getByRole('button', { name: /^Subagents of/u })
    .click();
});

test('subagents are listed oldest first, though the source sends them newest first', async () => {
  await expect(Subagents.rows()).toHaveCount(7);

  expect(await Subagents.order()).toEqual([
    'stuck-reader',
    'type-fixer',
    'lint-fixer',
    'schema-checker',
    'docs-writer',
    'hooks-builder',
    'relay-tester',
  ]);
});

test('a subagent that joins later lands at the bottom', async () => {
  await page.request.post(
    `${missionControl}/api/agents/__stub/change?name=subagent-new`,
  );

  await expect(Subagents.rows()).toHaveCount(8);
  expect((await Subagents.order()).at(-1)).toBe('late-joiner');
});
