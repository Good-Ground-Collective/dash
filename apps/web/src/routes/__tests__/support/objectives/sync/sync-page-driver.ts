import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';

const listenersSchema = z.object({ count: z.number() });
const requestsSchema = z.object({ requests: z.array(z.string()) });

export const syncEpicPath = '/objectives/E_passkeys';

export const syncPageDriverPropsSchema = z.object({
  page: z.custom<Page>(),
  missionControl: z.url(),
});

/** Drives the header's Sync now and the stub behind it. */
export class SyncPageDriver {
  private readonly props: z.output<typeof syncPageDriverPropsSchema>;

  constructor(props: z.input<typeof syncPageDriverPropsSchema>) {
    this.props = syncPageDriverPropsSchema.parse(props);
  }

  region(page: Page = this.props.page): Locator {
    return page.locator('[data-part="objective-sync"]');
  }

  button(page: Page = this.props.page): Locator {
    return this.region(page).getByRole('button', { name: /^Sync/u });
  }

  async stub(path: string): Promise<void> {
    await this.props.page.request.post(`${this.props.missionControl}${path}`);
  }

  /** Opens the page and waits for its live stream, so an event published next reaches it. */
  async open(path = syncEpicPath): Promise<void> {
    const { page, missionControl } = this.props;
    await page.goto(path);
    await expect
      .poll(async () => {
        const reply = await page.request.post(
          `${missionControl}/briefing/__stub/listeners`,
        );
        return listenersSchema.parse(await reply.json()).count;
      })
      .toBeGreaterThan(0);
  }

  /** Ends the awaited read, as Mission Control's finish event does. */
  async finish(props: {
    status: string;
    message?: string;
    connectionId?: string;
  }): Promise<void> {
    const query = new URLSearchParams(props).toString();
    await this.stub(`/objectives/__stub/sync-finished?${query}`);
  }

  async requests(): Promise<string[]> {
    const { page, missionControl } = this.props;
    const reply = await page.request.post(
      `${missionControl}/objectives/__stub/sync-requests`,
    );
    return requestsSchema.parse(await reply.json()).requests;
  }

  /**
   * Presses Sync now, then waits for Mission Control to hear it and for the page to receive the
   * action's answer, so a clock moved next can't run ahead of it. The page reads the answer as
   * soon as its body arrives, which is before it runs the evaluation asked for afterwards.
   */
  async press(): Promise<void> {
    const { page } = this.props;
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().includes('/syncNow'),
    );
    await this.button().click();
    await (await answer).finished();
    await page.evaluate(() => Promise.resolve());
    await expect.poll(() => this.requests()).toHaveLength(1);
  }
}
