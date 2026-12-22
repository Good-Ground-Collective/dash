import { expect, type Page } from '@playwright/test';
import { ShellParts } from './shell-parts.ts';

/** How a page lays out beside the sidebar, measured in the browser. */
export class ShellLayout {
  /**
   * Gives the page a classic scrollbar, which takes its width from the page. It is the tighter case,
   * and styling it makes Chromium draw one on every platform, where the default differs.
   * The browser must be launched without `--hide-scrollbars`.
   */
  static async showClassicScrollbar(page: Page): Promise<void> {
    await page.addStyleTag({
      content:
        'html { overflow-y: scroll } ::-webkit-scrollbar { width: 15px }',
    });
    await expect
      .poll(() =>
        page.evaluate(
          () => window.innerWidth - document.documentElement.clientWidth,
        ),
      )
      .toBe(15);
  }

  /**
   * The visible elements of the page that reach left of the sidebar's right edge. The main
   * column's own edge can't show a negative margin or a fixed element pulled under the sidebar.
   */
  static async underSidebar(page: Page): Promise<string[]> {
    const { right } = await ShellParts.box(ShellParts.sidebar(page));
    return page.evaluate((edge) => {
      const sidebar = document.querySelector('.shell > .sidebar');
      return [...document.body.querySelectorAll('*')]
        .filter((element) => {
          if (sidebar?.contains(element) || element.contains(sidebar)) {
            return false;
          }
          const box = element.getBoundingClientRect();
          return (
            box.width > 1 &&
            box.height > 1 &&
            box.left < edge - 0.5 &&
            box.right > 0 &&
            element.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            })
          );
        })
        .map((element) => {
          const { left, width } = element.getBoundingClientRect();
          return `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''} at ${Math.round(left)} px, ${Math.round(width)} px wide`;
        });
    }, right);
  }
}
