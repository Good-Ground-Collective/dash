import type { Locator } from '@playwright/test';

/** Layout checks for the phone-width viewport. */
export class PhoneLayout {
  /**
   * Whether something else paints over the middle of the element, or it sits
   * outside the viewport. An open menu turns off pointer events on the body,
   * which hit testing honours, so they are switched back on for the probe.
   */
  static async isCovered(locator: Locator): Promise<boolean> {
    return locator.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const inView =
        box.top >= 0 &&
        box.left >= 0 &&
        box.right <= window.innerWidth &&
        box.bottom <= window.innerHeight;
      const bodyPointerEvents = document.body.style.pointerEvents;
      document.body.style.pointerEvents = 'auto';
      const topmost = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      document.body.style.pointerEvents = bodyPointerEvents;
      return !inView || topmost === null || !element.contains(topmost);
    });
  }
}
