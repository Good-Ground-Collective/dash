import { type APIRequestContext, expect, type Page } from '@playwright/test';

/** What a switch is posted with, such as the records to seed. */
export type SwitchOptions = Parameters<APIRequestContext['post']>[1];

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
