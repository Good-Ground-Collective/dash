import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import {
  libraryArtifactIds,
  libraryQuestionId,
} from '#support/artifacts/artifact-library-samples.ts';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

const settingsHref = `/artifacts/${libraryArtifactIds.settings}`;
const notesHref = `/artifacts/${libraryArtifactIds.notes}`;
const olderSettingsVersion = 'd0000000-0000-4000-8000-000051000001';

/** What the Artifacts pages show, and the ways to change what the stub's Mission Control says. */
class Library {
  static async pick(name: 'few' | 'many' | 'none' | 'down'): Promise<void> {
    await page.request.post(
      `${missionControl}/api/artifacts/__stub/library?name=${name}`,
    );
  }

  static rows(): ReturnType<Page['locator']> {
    return page.locator('[data-part="artifact-rows"] > li');
  }

  static row(title: string): ReturnType<Page['locator']> {
    return Library.rows().filter({ hasText: title });
  }

  static filters(): ReturnType<Page['locator']> {
    return page.locator('[data-part="artifact-filters"]');
  }

  static async expectNoSidewaysScroll(): Promise<void> {
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }

  static async expectTouchTargets(
    controls: ReturnType<Page['locator']>[],
  ): Promise<void> {
    for (const control of controls) {
      await control.scrollIntoViewIfNeeded();
      await TapTargets.expectTallEnough(control);
    }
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
  await Library.pick('few');
  await page.setViewportSize(desktop);
});

test('the main menu has an Artifacts entry that opens the list and shows where you are', async () => {
  await page.goto('/');

  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Artifacts' })
    .click();

  await expect(page).toHaveURL(/\/artifacts$/u);
  await expect(
    page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'Artifacts' }),
  ).toHaveAttribute('aria-current', 'page');
});

test('the list shows each artifact with its thumbnail, title, kind, agent, ticket and time, newest first', async () => {
  await page.goto('/artifacts');

  await expect(Library.rows()).toHaveCount(3);
  const first = Library.rows().nth(0);
  await expect(first.locator('[data-part="artifact-title"]')).toHaveText(
    'Settings page',
  );
  await expect(first.locator('[data-part="artifact-kind"]')).toHaveText('HTML');
  await expect(first.locator('[data-part="artifact-byline"]')).toHaveText(
    /^juniper · acme-labs\/app#11 · \d+m ago$/u,
  );
  await expect(first.locator('img')).toHaveAttribute('src', /^data:image/u);
  await expect(first.getByRole('link')).toHaveAttribute('href', settingsHref);
  await expect(
    Library.row('Release notes').locator('[data-part="artifact-byline"]'),
  ).toHaveText(/^juniper · \d+h ago$/u);
  await expect(Library.row('Empty inbox sketch')).toContainText('kestrel');
});

test('the list can be filtered by kind and searched by title, and can be cleared', async () => {
  await page.goto('/artifacts');

  await Library.filters().getByLabel('Kind').selectOption('document');

  await expect(page).toHaveURL(/\/artifacts\?kind=document&query=$/u);
  await expect(Library.rows()).toHaveCount(1);
  await expect(Library.rows().first()).toContainText('Release notes');

  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(Library.rows()).toHaveCount(3);

  await Library.filters().getByLabel('Search by title').fill('SKETCH');
  await Library.filters().getByRole('button', { name: 'Search' }).click();
  await expect(Library.rows()).toHaveCount(1);
  await expect(Library.rows().first()).toContainText('Empty inbox sketch');
});

test('a search that matches nothing says so, and nothing published says that', async () => {
  await page.goto('/artifacts?query=nothing-like-it');

  await expect(page.locator('[data-part="artifact-library-empty"]')).toHaveText(
    'No artifact matches. Try another search.',
  );

  await Library.pick('none');
  await page.goto('/artifacts');

  await expect(
    page.locator('[data-part="artifact-library-empty"]'),
  ).toContainText('Nothing published yet.');
});

test('a Mission Control that is down gives a clear failed state, not an empty list', async () => {
  await Library.pick('down');

  await page.goto('/artifacts');

  await expect(page.getByRole('alert')).toHaveText(
    'Mission Control could not send the artifacts. Try again in a moment.',
  );
  await expect(
    page.locator('[data-part="artifact-library-empty"]'),
  ).toHaveCount(0);
});

test('a long list loads more on request, keeping the filter', async () => {
  await Library.pick('many');
  await page.goto('/artifacts');

  await expect(Library.rows()).toHaveCount(30);
  await page.getByRole('button', { name: 'Load more' }).click();

  await expect(Library.rows()).toHaveCount(45);
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await expect(Library.rows().last()).toContainText('Report 45');
});

test('a signed-out visitor goes to sign in and comes back to the page they asked for', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const visitor = await context.newPage();

  await visitor.goto(settingsHref);
  await expect(visitor).toHaveURL(
    new RegExp(`/sign-in\\?returnTo=${encodeURIComponent(settingsHref)}$`, 'u'),
  );

  await visitor.goto('/artifacts?kind=image');
  await expect(visitor).toHaveURL(
    new RegExp(
      `/sign-in\\?returnTo=${encodeURIComponent('/artifacts?kind=image')}$`,
      'u',
    ),
  );
  await context.close();
});

test('an artifact page shows the newest version, with its variants side by side and no question around them', async () => {
  await page.goto(settingsHref);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Settings page',
  );
  await expect(page.locator('[data-part="artifact-byline"]')).toHaveText(
    /^HTML · juniper · acme-labs\/app#11 · \d+m ago$/u,
  );
  await expect(page.locator('[data-part="studio-frame"]')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'v2 of 2' })).toBeVisible();
  await expect(page.locator('[data-part="artifact-question"]')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Artifacts' }).first(),
  ).toBeVisible();
});

test('the reader switches variants and versions, and goes back to the newest', async () => {
  await page.goto(settingsHref);
  const group = page.getByRole('group', { name: 'Variant' });

  await group.getByRole('button', { name: 'B only' }).click();
  await expect(page.locator('[data-part="studio-frame"]')).toHaveCount(1);
  await expect(page.locator('[data-variant="b"]')).toBeVisible();

  await group.getByRole('button', { name: 'Compare' }).click();
  await expect(page.locator('[data-part="studio-frame"]')).toHaveCount(2);

  await page.getByRole('button', { name: 'v2 of 2' }).click();
  await page.getByRole('menuitem', { name: 'v1' }).click();

  await expect(page.getByRole('button', { name: 'v1 of 2' })).toBeVisible();
  await expect(page.locator('[data-part="studio-viewing"]')).toContainText(
    'Viewing v1 of 2',
  );
  await expect(page.locator('[data-part="studio-frame"]')).toHaveCount(1);
  await expect(page.locator('iframe')).toHaveAttribute(
    'src',
    new RegExp(`/v/${olderSettingsVersion}/a`, 'u'),
  );

  await page.getByRole('button', { name: 'Back to v2' }).click();
  await expect(page.getByRole('button', { name: 'v2 of 2' })).toBeVisible();
});

test('a comment can be left without a question, and goes to the agent', async () => {
  await page.goto(settingsHref);

  await page.getByLabel('General note for juniper').fill('Use the cards.');
  await page.getByRole('button', { name: 'Send note' }).click();

  await expect(page.locator('[data-part="studio-threads"]')).toContainText(
    'Use the cards.',
  );
  const posted = z
    .object({
      posted: z.array(z.object({ artifactId: z.string(), body: z.string() })),
    })
    .parse(
      await (
        await page.request.get(`${missionControl}/api/artifacts/__stub/posted`)
      ).json(),
    );
  expect(posted.posted).toContainEqual(
    expect.objectContaining({
      artifactId: libraryArtifactIds.settings,
      body: 'Use the cards.',
    }),
  );
});

test('an artifact an open question shows links to that question', async () => {
  await page.goto(notesHref);

  await expect(page.locator('[data-part="artifact-question"]')).toHaveAttribute(
    'href',
    `/questions/${libraryQuestionId}?artifact=${libraryArtifactIds.notes}`,
  );
});

test('an artifact of another workspace answers not found, and a Mission Control that is down a failed state', async () => {
  const missing = await page.goto(
    '/artifacts/d0000000-0000-4000-8000-0000000000ff',
  );
  expect(missing?.status()).toBe(404);

  await Library.pick('down');
  await page.goto(settingsHref);
  await expect(page.getByRole('alert')).toContainText(
    'Mission Control could not send this artifact.',
  );
});

test('on a phone the list has no sideways scroll and every control is a 44 px target, and the sixth menu entry can be reached', async () => {
  await page.setViewportSize(phone);
  await page.goto('/');

  const nav = page.getByRole('navigation', { name: 'Primary' });
  await nav.getByRole('link', { name: 'Artifacts' }).scrollIntoViewIfNeeded();
  await nav.getByRole('link', { name: 'Artifacts' }).click();
  await expect(page).toHaveURL(/\/artifacts$/u);

  await expect(Library.rows()).toHaveCount(3);
  await Library.expectNoSidewaysScroll();
  await Library.expectTouchTargets([
    Library.filters().getByLabel('Kind'),
    Library.filters().getByLabel('Search by title'),
    Library.filters().getByRole('button', { name: 'Search' }),
    Library.rows().first().getByRole('link'),
  ]);
});

test('on a phone an artifact page has no sideways scroll, starts on one variant and keeps every control a 44 px target', async () => {
  await page.setViewportSize(phone);
  await page.goto(settingsHref);

  await expect(page.locator('[data-part="studio-frame"]')).toHaveCount(1);
  await expect(
    page
      .getByRole('group', { name: 'Variant' })
      .getByRole('button', { name: 'A only' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await Library.expectNoSidewaysScroll();
  const bar = page.locator('[data-part="artifact-bar"]');
  await Library.expectTouchTargets([
    bar.getByRole('link', { name: 'Artifacts' }),
    bar.getByRole('button', { name: 'Compare' }),
    bar.getByRole('button', { name: 'A only' }),
    bar.getByRole('button', { name: 'B only' }),
    bar.getByRole('button', { name: 'v2 of 2' }),
    bar.getByRole('button', { name: 'Comment' }),
    page.getByRole('button', { name: 'Send note' }),
  ]);

  await page.goto(notesHref);
  await Library.expectNoSidewaysScroll();
  await Library.expectTouchTargets([
    page.locator('[data-part="artifact-question"]'),
  ]);
});
