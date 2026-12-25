import { expect, type Locator } from '@playwright/test';
import { sidebarChoiceCookie } from '#lib/shell/sidebar/sidebar-choice-cookie.ts';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { ShellParts } from '#support/shell/shell-parts.ts';
import { SidebarChoiceSetup } from '#support/shell/sidebar-choice-setup.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/** The open workspace menu beside the expanded and collapsed sidebar, and as a sheet on a phone. */
export class WorkspaceMenuCapture {
  static async capture(
    props: CaptureProps & { theme: string; mode: string },
  ): Promise<void> {
    const { page, testInfo, theme, mode } = props;
    await page.request.post(
      `${props.missionControl}/api/workspaces/__stub/scenario?name=two-workspaces`,
    );
    const shoot = async (view: string, open: 'menu' | 'dialog') => {
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await page.waitForLoadState('networkidle');
      await ShellParts.workspace(page).click();
      const surface = page.getByRole(open);
      await ShellParts.expectInsideWindow(page, surface);
      await expect
        .poll(() => WorkspaceMenuCapture.isPaintedOnTop(surface))
        .toBe(true);
      await ScreenShot.attachWindow({
        page,
        name: `workspace-menu-${view}-${props.name}.png`,
        testInfo,
      });
    };

    await page.setViewportSize({ width: 1168, height: 800 });
    await page.context().clearCookies({ name: sidebarChoiceCookie.name });
    await shoot('1168-collapsed', 'menu');
    await SidebarChoiceSetup.expanded(page);
    await shoot('1168', 'menu');
    await page.setViewportSize(phone);
    await shoot('390', 'dialog');
    await page.setViewportSize(desktop);
  }

  /**
   * Whether nothing paints over the surface's left edge, which lies across the sidebar. The menu
   * takes its stacking order a frame after it appears, and until then the sidebar covers it. An
   * open menu turns off pointer events on the body, which hit testing honours, so they are
   * switched back on for the probe.
   */
  private static async isPaintedOnTop(surface: Locator): Promise<boolean> {
    return surface.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const bodyPointerEvents = document.body.style.pointerEvents;

      document.body.style.pointerEvents = 'auto';
      const topmost = document.elementFromPoint(
        box.left + 8,
        box.top + box.height / 2,
      );
      document.body.style.pointerEvents = bodyPointerEvents;

      return element.contains(topmost);
    });
  }
}
