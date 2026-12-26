import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { libraryArtifactIds } from '#support/artifacts/artifact-library-samples.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

const settingsHref = `/artifacts/${libraryArtifactIds.settings}`;

/** An artifact page that is following Mission Control's live events. */
class LiveArtifact {
  /** Opens `href` and waits for its live event stream, so an event published next reaches it. */
  static async open(href: string): Promise<void> {
    const stream = page.waitForResponse((response) =>
      response.url().endsWith('/events'),
    );
    await page.goto(href);
    await stream;
    await page.waitForLoadState('networkidle');
  }

  static async acceptAnotherVersion(): Promise<void> {
    await page.request.post(`${missionControl}/api/artifacts/__stub/accept`);
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  ({ missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ));
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test.afterEach(async () => {
  await page.request.post(
    `${missionControl}/api/artifacts/__stub/library?name=few`,
  );
});

test('an open artifact page shows a newly accepted version, keeping a general note half written', async () => {
  await LiveArtifact.open(settingsHref);
  const note = page.getByLabel('General note for juniper');
  await note.fill('Half a thought');

  await LiveArtifact.acceptAnotherVersion();

  await expect(page.getByRole('button', { name: 'v3 of 3' })).toBeVisible();
  await expect(note).toHaveValue('Half a thought');
});

test('a person who chose an older version keeps it when a new one is accepted', async () => {
  await LiveArtifact.open(settingsHref);
  await page.getByRole('button', { name: 'v2 of 2' }).click();
  await page.getByRole('menuitem', { name: 'v1' }).click();

  await LiveArtifact.acceptAnotherVersion();

  await expect(page.getByRole('button', { name: 'v1 of 3' })).toBeVisible();
});

test('a comment being written on a frame holds its version until it is dropped', async () => {
  await LiveArtifact.open(settingsHref);
  await page.getByRole('button', { name: 'Comment' }).click();
  const element = await page
    .locator('[data-variant="b"] iframe')
    .elementHandle();
  const frame = await element?.contentFrame();
  await frame?.evaluate(() => {
    const nonce = new URL(location.href).searchParams.get('nonce');
    const anchor = {
      selector: 'h1',
      textSnippet: 'Cards',
      box: { x: 0, y: 0, width: 80, height: 20 },
      viewportWidth: 420,
    };
    parent.postMessage(
      { source: 'dash-artifact', nonce, type: 'picked', anchor },
      '*',
    );
  });
  const composer = page.locator('[data-part="comment-composer"]');
  await composer.getByRole('textbox').fill('Tighten the cards');

  await LiveArtifact.acceptAnotherVersion();

  await expect(page.locator('[data-part="studio-viewing"]')).toContainText(
    'Viewing v2 of 3',
  );
  await expect(composer.getByRole('textbox')).toHaveValue('Tighten the cards');
  await composer.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'v3 of 3' })).toBeVisible();
});
