import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop } from './support/layout/tap-targets.ts';
import { ShellParts } from './support/shell/shell-parts.ts';
import { SidebarChoiceSetup } from './support/shell/sidebar-choice-setup.ts';
import { PasskeyEnrolment } from './support/workspaces/passkey-enrolment.ts';
import { StubWorkspaces } from './support/workspaces/stub-workspaces.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const myWorkspacesSchema = z.object({
  activeWorkspaceId: z.string().nullable(),
});

test.describe.configure({ mode: 'serial' });

let missionControl = '';

/** A signed-in person on Home, ready to follow a link that names a workspace. */
class Linking {
  static async open(page: Page, props: { scenario: string }): Promise<void> {
    await SidebarChoiceSetup.expanded(page);
    await ShellParts.signIn({ page, missionControl });
    await page.request.post(
      `${missionControl}/api/workspaces/__stub/scenario?name=${props.scenario}`,
    );
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  }

  /** The workspace Mission Control has the session acting in. */
  static async activeId(page: Page): Promise<string | null> {
    const answer = await page.request.get(
      `${missionControl}/api/workspaces/mine`,
    );
    return myWorkspacesSchema.parse(await answer.json()).activeWorkspaceId;
  }

  static named(page: Page, name: string) {
    return page.getByRole('button', { name: `Workspace, ${name}` });
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(desktop);
});

test('a link naming your other workspace switches to it and drops the name', async ({
  page,
}) => {
  await Linking.open(page, { scenario: 'two-workspaces' });

  await page.goto(
    `/agents?keep=a%20b&workspace=${StubWorkspaces.SECOND_ID}&also=1#frag`,
  );

  await expect(Linking.named(page, 'ThinkLP Staging')).toBeVisible();
  await expect(page).toHaveURL('/agents?keep=a%20b&also=1#frag');
});

test('a link naming an unknown or malformed workspace stays put, both alike', async ({
  page,
  baseURL,
}) => {
  await Linking.open(page, { scenario: 'two-workspaces' });
  const answers: { status: number; location: string | undefined }[] = [];

  for (const id of ['33333333-3333-4333-8333-333333333333', 'not-an-id']) {
    const path = `/agents?keep=1&workspace=${id}`;
    const answer = await page.request.get(`${baseURL}${path}`, {
      maxRedirects: 0,
    });
    answers.push({
      status: answer.status(),
      location: answer.headers()['location'],
    });

    await page.goto(path);
    await expect(page).toHaveURL('/agents?keep=1');
    await expect(Linking.named(page, 'Good Ground Collective')).toBeVisible();
  }

  const stayed = { status: 303, location: '/agents?keep=1' };
  expect(answers).toEqual([stayed, stayed]);
});

test('a refused linked switch loads the page in the old workspace', async ({
  page,
}) => {
  await Linking.open(page, { scenario: 'switch-refused' });

  await page.goto(`/?workspace=${StubWorkspaces.SECOND_ID}`);

  await expect(page).toHaveURL('/');
  await expect(Linking.named(page, 'Good Ground Collective')).toBeVisible();
});

test('hovering a link that names a workspace preloads it without switching', async ({
  page,
}) => {
  await Linking.open(page, { scenario: 'two-workspaces' });
  const href = `/agents?workspace=${StubWorkspaces.SECOND_ID}`;
  await page.locator('main').evaluate((main, href) => {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = 'Linked item';
    main.prepend(link);
  }, href);
  const preloaded = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === '/agents/__data.json' &&
      url.searchParams.get('workspace') === StubWorkspaces.SECOND_ID
    );
  });

  await page.getByRole('link', { name: 'Linked item' }).hover();

  await (await preloaded).finished();
  expect(await Linking.activeId(page)).toBe(StubWorkspaces.FIRST_ID);
});

for (const { from, to } of [
  { from: '/', to: '/' },
  { from: '/agents', to: '/agents' },
]) {
  test(`signed out on ${from}, signing in lands in the workspace the link names`, async ({
    page,
  }) => {
    await Linking.open(page, { scenario: 'two-workspaces' });
    await PasskeyEnrolment.thenSignOut({ page, missionControl });

    await page.goto(`${from}?workspace=${StubWorkspaces.SECOND_ID}`);
    if (from === '/') {
      await page.getByRole('link', { name: 'Sign in' }).click();
    }
    await page.getByRole('button', { name: 'Sign in with passkey' }).click();

    await expect(Linking.named(page, 'ThinkLP Staging')).toBeVisible();
    await expect(page).toHaveURL(to);
  });
}

test('a linked path starting with // never redirects off the site', async ({
  page,
  baseURL,
}) => {
  await Linking.open(page, { scenario: 'two-workspaces' });

  const answer = await page.request.get(
    `${baseURL}//evil.example/x?workspace=unknown`,
    { maxRedirects: 0 },
  );

  const location = answer.headers()['location'] ?? '';
  expect(location).toBe('/.//evil.example/x');
  expect(new URL(location, baseURL).origin).toBe(baseURL);
});
