import { expect, type Page, test, type TestInfo } from '@playwright/test';
import { z } from 'zod';
import { AgentIdentityCapture } from './support/agent-profiles/agent-identity-capture.ts';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { AgentProfileSeed } from './support/visual/agent-profile-seed.ts';
import { CiTabCapture } from './support/visual/ci-tab-capture.ts';
import { ObjectiveDetailCapture } from './support/visual/objective-detail-capture.ts';
import { ObjectiveMissionCapture } from './support/visual/objective-mission-capture.ts';
import { PullReviewCapture } from './support/visual/pull-review-capture.ts';
import { QuestionStudioCapture } from './support/visual/question-studio-capture.ts';
import { sampleAccounts } from './support/visual/sample-accounts.ts';
import { ReviewQueueCapture } from './support/visual/review-queue-capture.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';
import { SettingsPhoneCapture } from './support/visual/settings-phone-capture.ts';
import { SidebarStartCapture } from './support/visual/sidebar-start-capture.ts';
import { StatusMappingCapture } from './support/visual/status-mapping/status-mapping-capture.ts';
import { WorkspaceMenuCapture } from './support/workspaces/workspace-menu-capture.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const themes = ['characters', 'disciplined'] as const;
const modes = ['light', 'dark'] as const;
const screens = [
  { name: 'home', path: '/' },
  { name: 'home-all-objectives', path: '/?show=parked,done' },
  { name: 'github', path: '/github' },
  { name: 'github-mine', path: '/github?tab=mine' },
  { name: 'github-assigned', path: '/github?tab=assigned' },
  { name: 'github-ci', path: '/github?tab=ci' },
  { name: 'artifacts', path: '/artifacts' },
  { name: 'settings-profile', path: '/settings/profile' },
  { name: 'settings-security', path: '/settings/security' },
  { name: 'settings-github', path: '/settings/github' },
  { name: 'settings-watched-checks', path: '/settings/watched-checks' },
  { name: 'settings-briefings', path: '/settings/briefings' },
  { name: 'settings-claude-tokens', path: '/settings/claude-tokens' },
  { name: 'service-accounts', path: '/settings/service-accounts' },
  { name: 'settings-agents', path: '/settings/agents' },
  { name: 'settings-agent', path: AgentProfileSeed.PATH },
] as const;

test.describe.configure({ mode: 'serial' });

let missionControl = '';

/** Captures each screen into the test report, for review across every theme and mode. Pixel baselines come later. */
class Screens {
  /** Under the disciplined theme every status badge sits on the panel colour inside a solid border, whatever its tone. */
  static async expectStatusBadgesOnPanel(props: {
    page: Page;
    mode: (typeof modes)[number];
  }): Promise<void> {
    const badges = props.page.locator('[data-part="status-badge"]');
    const panel =
      props.mode === 'light' ? 'rgb(255, 255, 255)' : 'rgb(40, 39, 37)';

    await expect(badges.first()).toBeVisible();
    for (const badge of await badges.all()) {
      await expect(badge).toHaveCSS('background-color', panel);
      await expect(badge).toHaveCSS('border-top-style', 'solid');
    }
  }

  /** The sample service accounts, then agents that run on the benches among them. */
  static async seedAccounts(page: Page): Promise<void> {
    for (const account of sampleAccounts) {
      await page.request.post(
        `${missionControl}/api/auth/service-accounts/create`,
        {
          data: {
            ...account,
            description: `${account.name} on the desk`,
            scopes: ['heartbeat:write'],
          },
        },
      );
    }
    await AgentProfileSeed.add({ page, missionControl });
  }

  /** The watched checks section's edit modal on a desktop, then the section and its modal at phone width. */
  static async captureWatchedChecks(props: {
    page: Page;
    suffix: string;
    testInfo: TestInfo;
  }): Promise<void> {
    const { page, suffix, testInfo } = props;
    const edit = page.getByRole('button', { name: 'Edit acme-labs/web' });
    const dialog = page.getByRole('dialog');

    await page.goto('/settings/watched-checks');
    await edit.click();
    await expect(dialog).toBeVisible();
    await ScreenShot.attach({
      page,
      name: `settings-watched-checks-modal-${suffix}.png`,
      testInfo,
    });
    await page.keyboard.press('Escape');

    await page.setViewportSize(phone);
    await page.goto('/settings/watched-checks');
    await page.evaluate(() => window.scrollTo(0, 0));
    await ScreenShot.attach({
      page,
      name: `settings-watched-checks-390-${suffix}.png`,
      testInfo,
    });
    await edit.click();
    await expect(dialog).toBeVisible();
    await ScreenShot.attach({
      page,
      name: `settings-watched-checks-modal-390-${suffix}.png`,
      testInfo,
    });
    await page.setViewportSize(desktop);
  }

  /** The watched checks pass, then the Profile, Security, Claude tokens and agent pages at phone width. */
  static async capturePhonePasses(props: {
    page: Page;
    suffix: string;
    testInfo: TestInfo;
  }): Promise<void> {
    await Screens.captureWatchedChecks(props);
    await SettingsPhoneCapture.capture(props);
  }
}

/** Home on a busy day: the six collapsed items, two of them expanded, and the same on a phone. */
class BusyDay {
  static async capture(props: {
    page: Page;
    missionControl: string;
    name: string;
    testInfo: TestInfo;
  }): Promise<void> {
    const { page, testInfo } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `home-busy-day-${view}-${props.name}.png`,
        testInfo,
      });

    await page.request.post(
      `${props.missionControl}/integrations/github/__stub/feed?name=busy-day`,
    );
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.reload();
    await shoot('collapsed');

    const since = page.getByRole('region', {
      name: 'Since yesterday',
      exact: true,
    });
    await since
      .getByRole('button', { name: /^Sign-in with passkeys/u })
      .click();
    await since.getByRole('button', { name: /^4 more epics/u }).click();
    await shoot('expanded');

    await page.setViewportSize({ width: 390, height: 844 });
    await shoot('expanded-mobile');
    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.reload();
    await shoot('collapsed-mobile');
    await page.setViewportSize({ width: 1280, height: 720 });
  }
}

test.beforeAll(async ({ request }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  await request.post(`${missionControl}/api/auth/__stub/reset`);
});

for (const theme of themes) {
  for (const mode of modes) {
    test(`${theme} ${mode}: signed-in screens`, async ({ page }, testInfo) => {
      await page.request.post(`${missionControl}/api/auth/__stub/reset`);
      await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
      await Screens.seedAccounts(page);
      for (const stub of [
        '/integrations/github/__stub/scenario?name=linked',
        '/integrations/github/__stub/feed?name=populated',
        '/objectives/__stub/scenario?name=populated',
        '/briefing/__stub/scenario?name=ready',
        '/api/claude-tokens/__stub/scenario?name=lent',
        `/api/claude-tokens/__stub/scenario?name=readings&agentProfileId=${AgentProfileSeed.ID}&pinned=bb80`,
      ]) {
        await page.request.post(`${missionControl}${stub}`);
      }
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme, mode },
      });

      for (const screen of screens) {
        await page.goto(screen.path);
        await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        if (theme === 'disciplined' && screen.name === 'github') {
          await Screens.expectStatusBadgesOnPanel({ page, mode });
        }
        await ScreenShot.attach({
          page,
          name: `${screen.name}-${theme}-${mode}.png`,
          testInfo,
        });
      }
      await Screens.capturePhonePasses({
        page,
        suffix: `${theme}-${mode}`,
        testInfo,
      });
      await AgentIdentityCapture.capture({
        page,
        missionControl,
        suffix: `${theme}-${mode}`,
        testInfo,
      });

      await BusyDay.capture({
        page,
        missionControl,
        name: `${theme}-${mode}`,
        testInfo,
      });
      await CiTabCapture.capture({
        page,
        missionControl,
        name: `${theme}-${mode}`,
        testInfo,
      });
    });

    test(`${theme} ${mode}: objective detail and question studio`, async ({
      page,
    }, testInfo) => {
      await page.request.post(`${missionControl}/api/auth/__stub/reset`);
      await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme, mode },
      });
      const capture = {
        page,
        missionControl,
        name: `${theme}-${mode}`,
        testInfo,
      };
      await ObjectiveDetailCapture.capture(capture);
      await ObjectiveMissionCapture.capture(capture);
      await QuestionStudioCapture.capture(capture);
      await SidebarStartCapture.capture({ ...capture, theme, mode });
      await StatusMappingCapture.capture(capture);
      await WorkspaceMenuCapture.capture({ ...capture, theme, mode });
    });

    test(`${theme} ${mode}: review queue`, async ({ page }, testInfo) => {
      await page.request.post(`${missionControl}/api/auth/__stub/reset`);
      await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
      await page.request.post(
        `${missionControl}/integrations/github/__stub/scenario?name=linked`,
      );
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme, mode },
      });
      await ReviewQueueCapture.capture({
        page,
        missionControl,
        name: `${theme}-${mode}`,
        testInfo,
      });
    });

    test(`${theme} ${mode}: pull request review`, async ({
      page,
    }, testInfo) => {
      await page.request.post(`${missionControl}/api/auth/__stub/reset`);
      await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
      await page.request.post(
        `${missionControl}/objectives/__stub/scenario?name=populated`,
      );
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme, mode },
      });
      await PullReviewCapture.capture({
        page,
        missionControl,
        name: `${theme}-${mode}`,
        testInfo,
      });
    });

    test(`${theme} ${mode}: sign-in`, async ({
      browser,
      baseURL,
    }, testInfo) => {
      const context = await browser.newContext({ baseURL: baseURL ?? '' });
      await context.addCookies([
        { name: 'dash-theme', value: theme, url: baseURL ?? '' },
        { name: 'dash-mode', value: mode, url: baseURL ?? '' },
      ]);
      const page = await context.newPage();

      await page.goto('/sign-in');
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      await ScreenShot.attach({
        page,
        name: `sign-in-${theme}-${mode}.png`,
        testInfo,
      });
      await page.goto('/recover');
      await ScreenShot.attach({
        page,
        name: `recover-${theme}-${mode}.png`,
        testInfo,
      });
      await context.close();
    });
  }
}
