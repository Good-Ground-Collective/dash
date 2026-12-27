import type { Page, TestInfo } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { AgentProfileSeed } from '#support/visual/agent-profile-seed.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

const screens = [
  { name: 'settings-profile', path: '/settings/profile' },
  { name: 'settings-security', path: '/settings/security' },
  { name: 'settings-workspace', path: '/settings/workspace' },
  { name: 'settings-workspace-members', path: '/settings/workspace/members' },
  { name: 'settings-benches', path: '/settings/benches' },
  { name: 'settings-claude-tokens', path: '/settings/claude-tokens' },
  { name: 'settings-agents', path: '/settings/agents' },
  { name: 'settings-agent', path: AgentProfileSeed.PATH },
];

/**
 * The Profile, Security, workspace, benches, Claude tokens and agent pages at phone width, scrolled to the top, then
 * back to the desktop viewport.
 */
export class SettingsPhoneCapture {
  static async capture(props: {
    page: Page;
    suffix: string;
    testInfo: TestInfo;
  }): Promise<void> {
    const { page, suffix, testInfo } = props;

    await page.setViewportSize(phone);
    for (const { name, path } of screens) {
      await page.goto(path);
      await page.evaluate(() => window.scrollTo(0, 0));
      await ScreenShot.attach({
        page,
        name: `${name}-390-${suffix}.png`,
        testInfo,
      });
    }
    await page.setViewportSize(desktop);
  }
}
