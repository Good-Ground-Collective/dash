import { expect, type Page } from '@playwright/test';
import type { SwitchOptions } from './switch-options.ts';

/** The Mission Control stub's switches. A refused one fails the test, so a misnamed scenario can't leave a page unfilled unnoticed. */
export class StubSwitches {
  static async post(props: {
    page: Page;
    missionControl: string;
    path: string;
    options?: SwitchOptions;
  }): Promise<void> {
    const reply = await props.page.request.post(
      `${props.missionControl}${props.path}`,
      props.options,
    );
    expect(reply.ok(), props.path).toBe(true);
  }
}
