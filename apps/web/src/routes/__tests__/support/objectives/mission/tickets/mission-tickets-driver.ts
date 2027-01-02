import { expect, type Page, type Request } from '@playwright/test';
import { z } from 'zod';
import { missionEpicPath } from '#support/objectives/mission/mission-page-driver.ts';
import { MissionStartDriver } from '#support/objectives/mission/mission-start-driver.ts';
import { SyncPageDriver } from '#support/objectives/sync/sync-page-driver.ts';

const missionTicketsDriverPropsSchema = z.object({
  page: z.custom<Page>((value) => value instanceof Object),
  missionControl: z.url(),
});

/** The syncs and readiness questions behind the Start mission sheet's ticket row. */
export class MissionTicketsDriver {
  private readonly page: Page;
  private readonly start: MissionStartDriver;
  private readonly sync: SyncPageDriver;

  constructor(props: z.input<typeof missionTicketsDriverPropsSchema>) {
    const parsed = missionTicketsDriverPropsSchema.parse(props);
    this.page = parsed.page;
    this.start = new MissionStartDriver(parsed);
    this.sync = new SyncPageDriver(parsed);
  }

  /** Opens the sheet once the page follows the live stream, so an event published next reaches it. */
  async openSheet(path = missionEpicPath): Promise<void> {
    await this.sync.open(path);
    await this.start.trigger().click();
    await expect(this.start.sheet()).toBeVisible();
  }

  async answerSync(name: 'accepted' | 'cooldown'): Promise<void> {
    await this.sync.stub(`/objectives/__stub/sync-answer?name=${name}`);
  }

  /** The syncs Mission Control has heard since this was called. */
  async syncsFromHere(): Promise<() => Promise<string[]>> {
    const before = (await this.sync.requests()).length;
    return async () => (await this.sync.requests()).slice(before);
  }

  /** Counts the readiness questions and syncs the browser asks for from here until `stop`. */
  recordAsks() {
    const asks = { readiness: 0, sync: 0 };
    const record = (request: Request): void => {
      const { pathname } = new URL(request.url());
      if (pathname.endsWith('/mission/readiness')) asks.readiness += 1;
      if (request.method() === 'POST' && pathname.endsWith('/sync')) {
        asks.sync += 1;
      }
    };
    this.page.on('request', record);
    return { asks, stop: () => this.page.off('request', record) };
  }

  /** Publishes `objectives.synced`, for the GitHub connection when none is named. */
  async publishSynced(connectionId?: string): Promise<void> {
    const query =
      connectionId === undefined
        ? ''
        : `?${new URLSearchParams({ connectionId }).toString()}`;
    await this.sync.stub(`/objectives/__stub/synced${query}`);
  }

  /**
   * Publishes a sync and waits for the page to have read itself again for it, by which time any
   * request the sheet made on hearing the same event has been recorded.
   */
  async publishSyncedAndSettle(connectionId?: string): Promise<void> {
    const reread = this.page.waitForResponse((response) =>
      response.url().includes('__data.json'),
    );
    await this.publishSynced(connectionId);
    await (await reread).finished();
  }

  /** Waits for the `times`th readiness question to have been asked and answered. */
  async answeredTimes(
    times: number,
    asks: { readiness: number },
  ): Promise<void> {
    await expect.poll(() => asks.readiness).toBe(times);
    await this.settled();
  }

  /** Waits for the sheet to have no readiness question under way. */
  async settled(): Promise<void> {
    await expect(
      this.start.sheet().locator('section[aria-busy]'),
    ).toHaveAttribute('aria-busy', 'false');
  }
}
