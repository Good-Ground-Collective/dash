import { errors, expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';

const listenersSchema = z.object({ count: z.number() });

export const reviewRequest = 'acme-labs/api/pull/405';

/** The Read these lines panel as the person sees it, and the stub's control over what Mission Control says about it. */
export class ReviewPicksDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: { page: Page; missionControl: string }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
  }

  panel(): Locator {
    return this.page.getByRole('region', {
      name: 'Read these lines',
      exact: true,
    });
  }

  reEvaluate(): Locator {
    return this.panel().getByRole('button', { name: /^Re-evaluat/u });
  }

  /** The stubs as every test starts: the fresh picks, no refusal. */
  async reset(): Promise<void> {
    await this.scenario('fresh');
    await this.refuse('none');
  }

  async scenario(name: string): Promise<void> {
    await this.control(`scenario?name=${name}`);
  }

  async refuse(as: string): Promise<void> {
    await this.control(`refusal?as=${as}`);
  }

  /** Ends the run: the stub sends `review-picks.ready`, after changing what the read says when `name` is given. */
  async finish(props: {
    id?: string;
    outcome?: string;
    name?: string;
  }): Promise<void> {
    const query = new URLSearchParams({
      id: props.id ?? reviewRequest,
      outcome: props.outcome ?? 'picked',
    });
    if (props.name !== undefined) query.set('name', props.name);
    await this.control(`ready?${query.toString()}`);
  }

  async open(id = reviewRequest): Promise<void> {
    await this.page.goto(`/github/pulls/${encodeURIComponent(id)}`);
    await expect(this.panel()).toBeVisible();
    await this.listening();
  }

  /** Opens another pull request the way a link inside the app does, so the page is not reloaded. */
  async goToPullInApp(id: string): Promise<void> {
    await this.page.evaluate(
      (href) => {
        const link = document.createElement('a');
        link.href = href;
        document.body.append(link);
        link.click();
        link.remove();
      },
      `/github/pulls/${encodeURIComponent(id)}`,
    );
    await expect(this.page).toHaveURL(
      new RegExp(`${encodeURIComponent(id)}$`, 'u'),
    );
    await expect(this.panel()).toBeVisible();
  }

  /**
   * Makes the next page opened reload its data, by storing a time zone other than the browser's,
   * and holds what that reload read. `read` settles once it has read, and `deliver` hands it to the
   * page, then says whether the panel read the picks again before the wait ran out.
   */
  async holdReload(): Promise<{
    read: Promise<void>;
    deliver: () => Promise<boolean>;
  }> {
    await this.page.request.post(
      `${this.missionControl}/api/people/me/time-zone`,
      { data: { timeZone: 'Pacific/Auckland' } },
    );
    const read = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    await this.page.route(
      '**/__data.json*',
      async (route) => {
        const response = await route.fetch();
        read.resolve();
        await released.promise;
        await route.fulfill({ response });
      },
      { times: 1 },
    );

    return {
      read: read.promise,
      deliver: async () => {
        const readAgain = this.picksReadAgain();
        released.resolve();
        return readAgain;
      },
    };
  }

  /** Waits until the page's live event stream is open, so no event is sent before it listens. */
  async listening(): Promise<void> {
    await expect
      .poll(async () => {
        const response = await this.page.request.get(
          `${this.missionControl}/briefing/__stub/listeners`,
        );
        return listenersSchema.parse(await response.json()).count;
      })
      .toBeGreaterThan(0);
  }

  async overflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  private async picksReadAgain(): Promise<boolean> {
    try {
      await this.page.waitForResponse(
        (response) =>
          response.url().startsWith(`${this.missionControl}/review-picks/`),
        { timeout: 5_000 },
      );
      return true;
    } catch (error) {
      if (error instanceof errors.TimeoutError) return false;
      throw error;
    }
  }

  private async control(action: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/review-picks/__stub/${action}`,
    );
  }
}
