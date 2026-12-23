import { expect, type Page, type TestInfo } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { AgentProfileSeed } from '#support/visual/agent-profile-seed.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

interface IdentityShot {
  page: Page;
  missionControl: string;
  suffix: string;
  testInfo: TestInfo;
}

const app = {
  appId: '1234',
  slug: 'night-shift',
  installationId: '5678',
  privateKey: '-----BEGIN FAKE KEY-----\nnot-a-key\n-----END FAKE KEY-----',
};

/**
 * The Identity section of the seeded agent's page: connected, broken, refused and not connected,
 * on a desktop and on a phone.
 */
export class AgentIdentityCapture {
  static async capture(props: IdentityShot): Promise<void> {
    await AgentIdentityCapture.captureAt({ ...props, viewport: desktop });
    await AgentIdentityCapture.captureAt({ ...props, viewport: phone });
    await props.page.setViewportSize(desktop);
  }

  private static async captureAt(
    props: IdentityShot & { viewport: typeof desktop | typeof phone },
  ): Promise<void> {
    const { page, missionControl, viewport, testInfo } = props;
    const profile = `${missionControl}/api/agent-profiles/${AgentProfileSeed.PATH.split('/').at(-1)}`;
    const section = page.getByRole('region', { name: 'Identity' });
    const shoot = async (state: string) =>
      ScreenShot.attachPart({
        part: section,
        name: `agent-identity-${state}-${viewport.width}-${props.suffix}.png`,
        testInfo,
      });

    await page.setViewportSize(viewport);
    await page.request.put(`${profile}/github-app`, { data: app });
    await page.goto(AgentProfileSeed.PATH);
    await page.waitForLoadState('networkidle');
    await expect(section).toContainText('Connected');
    await shoot('connected');

    await page.request.post(`${profile}/break-github-app`);
    await page.reload();
    await expect(section).toContainText('Broken');
    await shoot('broken');

    await page.request.delete(`${profile}/github-app`);
    await page.reload();
    await expect(section).toContainText('Not connected');
    await shoot('not-connected');

    await page.waitForLoadState('networkidle');
    await section.getByRole('button', { name: 'Connect' }).click();
    await page.getByLabel('App id').fill(app.appId);
    await page.getByLabel('Slug').fill(app.slug);
    await page.getByLabel('Installation id').fill('403');
    await page.getByLabel('Private key').fill(app.privateKey);
    await section.locator('button[type="submit"]').click();
    await expect(section.getByRole('alert')).toBeVisible();
    await shoot('refused');

    await page.request.put(`${profile}/github-app`, { data: app });
  }
}
