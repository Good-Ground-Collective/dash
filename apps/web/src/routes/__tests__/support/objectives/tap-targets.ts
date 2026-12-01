import type { Page } from '@playwright/test';

const minimumTapTarget = 44;

/** Whether the Objectives page's controls are big enough to tap, measured in the browser. */
export class TapTargets {
  /** Visible links and buttons shorter than a finger's tap target, named by their text. */
  static async smallControls(page: Page): Promise<string[]> {
    return page.evaluate((minimum) => {
      const controls = document.querySelectorAll<HTMLElement>(
        'main a, main button, main input, main select, header a, header button',
      );
      return [...controls].flatMap((control) => {
        const box = control.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return [];
        if (control.closest('.visually-hidden') !== null) return [];
        return box.height + 0.5 >= minimum
          ? []
          : [
              `${control.tagName.toLowerCase()} "${(control.textContent ?? '').trim().slice(0, 40)}" ${String(Math.round(box.height))}px`,
            ];
      });
    }, minimumTapTarget);
  }
}
