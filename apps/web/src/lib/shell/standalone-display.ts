import { z } from 'zod';

const iosStandaloneSchema = z
  .object({ standalone: z.boolean() })
  .transform(({ standalone }) => standalone);

/** Whether this page runs as an installed app on a touch device, where the browser offers no pull-to-refresh of its own. */
export class StandaloneDisplay {
  static isActive(props: { win: Window }): boolean {
    const { win } = props;
    const iosStandalone = iosStandaloneSchema.safeParse(win.navigator);
    const installed =
      win.matchMedia('(display-mode: standalone)').matches ||
      (iosStandalone.success && iosStandalone.data);
    const touch = win.navigator.maxTouchPoints > 0 || 'ontouchstart' in win;
    return installed && touch;
  }
}
