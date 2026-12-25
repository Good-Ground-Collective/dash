import { type APIResponse, expect, type Locator } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

/**
 * An epic's detail page with no mission, with a running mission, with one that stopped reporting,
 * and with a mission waiting on the viewer, each on desktop and a phone, and an initiative's page
 * with its reasons, numbered epic order and current wave.
 */
export class ObjectiveMissionCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo, missionControl } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `objective-mission-${view}-${props.name}.png`,
        testInfo,
      });
    const post = async (path: string) =>
      page.request.post(`${missionControl}${path}`);
    const heading = page.getByRole('heading', {
      level: 1,
      name: 'Sign-in with passkeys',
    });

    await post('/objectives/__stub/scenario?name=populated');
    await post('/api/needs-you/__stub/scenario?name=boundary');
    for (const [scenario, label] of [
      ['none', 'no-mission'],
      ['running', 'running'],
      ['planned', 'planned'],
      ['stale', 'stale'],
      ['waiting', 'waiting'],
    ] as const) {
      await post(`/objectives/__stub/mission?name=${scenario}`);
      for (const [size, view] of [
        [desktop, 'desktop'],
        [phone, '390'],
      ] as const) {
        await page.setViewportSize(size);
        await page.goto('/objectives/E_passkeys?tab=mission');
        await expect(heading).toBeVisible();
        if (scenario !== 'none') {
          await expect(
            page.getByRole('region', { name: 'Mission' }),
          ).toBeVisible();
        }
        if (scenario === 'stale') {
          await expect(
            page.getByRole('region', { name: 'Mission' }),
          ).toContainText('Stopped reporting');
        }
        if (scenario === 'waiting') {
          await expect(
            page.getByRole('button', { name: 'Answer' }),
          ).toBeVisible();
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await shoot(`${label}-${view}`);
      }
    }
    await ObjectiveMissionCapture.captureInitiative({ ...props, post });
    await ObjectiveMissionCapture.captureHeaderControls({ ...props, post });
    await ObjectiveMissionCapture.captureStop({
      ...props,
      post,
      heading,
    });
    await post('/api/needs-you/__stub/scenario?name=empty');
    await page.setViewportSize(desktop);
  }

  /**
   * An initiative's page with a mission over it, with and without planned waves, which lists the
   * epics in order beside the current epic's waves, and a member epic's page, which has no panel.
   */
  private static async captureInitiative(props: {
    page: CaptureProps['page'];
    testInfo: CaptureProps['testInfo'];
    name: string;
    post: (path: string) => Promise<APIResponse>;
  }): Promise<void> {
    const { page, testInfo, post } = props;
    for (const [scenario, label, wave] of [
      ['initiative', 'initiative', 'Wave 1 tickets'],
      ['initiative-planned', 'initiative-planned', 'Wave 2 tickets'],
    ] as const) {
      await post(`/objectives/__stub/mission?name=${scenario}`);
      for (const [size, view] of [
        [desktop, 'desktop'],
        [phone, '390'],
      ] as const) {
        await page.setViewportSize(size);
        await page.goto('/objectives/PVT_launch?tab=mission');
        await expect(
          page.getByRole('heading', { level: 1, name: 'Public launch' }),
        ).toBeVisible();
        const panel = page.getByRole('region', { name: 'Mission' });
        await expect(panel).toBeVisible();
        await expect(
          panel.locator('ol[aria-label="Epic order"] > li'),
        ).toHaveCount(7);
        await expect(
          panel.locator('ol[aria-label="Epic order"] > li[data-state="done"]'),
        ).toHaveCount(2);
        await expect(
          panel.locator('[data-part="waiting-on-you"]'),
        ).toContainText('Review bot usage limit, resets 07:00 UTC');
        await expect(panel.getByRole('list', { name: wave })).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, 0));
        await ScreenShot.attach({
          page,
          name: `objective-mission-${label}-${view}-${props.name}.png`,
          testInfo,
        });

        await page.goto('/objectives/E_passkeys?tab=mission');
        await expect(
          page.getByRole('heading', {
            level: 1,
            name: 'Sign-in with passkeys',
          }),
        ).toBeVisible();
        await expect(page.getByRole('region', { name: 'Mission' })).toHaveCount(
          0,
        );
      }
    }
    await post('/objectives/__stub/mission?name=none');
  }

  /** The page header while a mission chat runs, and with its Stop asking to be confirmed. */
  private static async captureHeaderControls(props: {
    page: CaptureProps['page'];
    testInfo: CaptureProps['testInfo'];
    name: string;
    post: (path: string) => Promise<APIResponse>;
  }): Promise<void> {
    const { page, testInfo, post } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `objective-mission-header-${view}-${props.name}.png`,
        testInfo,
      });

    await post('/objectives/__stub/mission?name=running');
    for (const state of ['running', 'paused'] as const) {
      await post(`/objectives/__stub/mission-chat?state=${state}`);
      for (const [size, view] of [
        [desktop, 'desktop'],
        [phone, '390'],
      ] as const) {
        await page.setViewportSize(size);
        await page.goto('/objectives/E_passkeys?tab=mission');
        const controls = page.locator('[data-part="objective-actions"]');
        await expect(controls).toBeVisible();
        await shoot(`${state}-${view}`);

        await controls.locator('summary', { hasText: 'Stop' }).click();
        await shoot(`${state}-stop-confirm-${view}`);
      }
    }
    await post('/objectives/__stub/mission-chat?state=none');
  }

  private static async captureStop(props: {
    page: CaptureProps['page'];
    testInfo: CaptureProps['testInfo'];
    name: string;
    post: (path: string) => Promise<APIResponse>;
    heading: Locator;
  }): Promise<void> {
    const { page, testInfo, post, heading } = props;
    const panel = page.getByRole('region', { name: 'Mission' });
    const shoot = async (view: string) =>
      ScreenShot.attachPart({
        part: panel.locator('header').first(),
        name: `objective-mission-${view}-${props.name}.png`,
        testInfo,
      });

    await post('/objectives/__stub/mission?name=running');
    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await page.goto('/objectives/E_passkeys?tab=mission');
      await expect(heading).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(`stop-before-${view}`);

      await panel.locator('summary', { hasText: 'Stop mission' }).click();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(`stop-confirm-${view}`);

      await panel.getByRole('button', { name: 'Ask it to stop' }).click();
      await expect(panel.getByRole('status')).toHaveText('Stop requested');
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(`stop-requested-${view}`);

      await post('/objectives/__stub/mission-stop-delivered');
      await page.goto('/objectives/E_passkeys?tab=mission');
      await expect(panel.getByRole('status')).toHaveText('Stop delivered');
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(`stop-delivered-${view}`);

      await post('/objectives/__stub/mission?name=running');
      await page.goto('/objectives/E_passkeys?tab=mission');
      await expect(heading).toBeVisible();
      await panel.locator('summary', { hasText: 'Stop mission' }).click();
      await panel.getByRole('button', { name: 'Ask it to stop' }).click();
      await expect(panel.getByRole('status')).toHaveText('Stop requested');
      await post('/objectives/__stub/mission-stop-expired');
      await page.goto('/objectives/E_passkeys?tab=mission');
      await expect(panel.getByRole('status')).toHaveText('Stop expired');
      await expect(
        panel.locator('summary', { hasText: 'Stop mission' }),
      ).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(`stop-expired-${view}`);

      await post('/objectives/__stub/mission?name=running');
    }
  }
}
