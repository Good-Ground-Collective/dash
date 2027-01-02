import {
  expect,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import { z } from 'zod';
import { MissionStartDriver } from '#support/objectives/mission/mission-start-driver.ts';
import type {
  PreparationScenario,
  PrepareScenario,
} from '#support/objectives/mission/preparation/mission-preparation-stub.ts';

const missionPreparationDriverPropsSchema = z.object({
  page: z.custom<Page>((value) => value instanceof Object),
  missionControl: z.url(),
});

/** The form actions heard so far, until `stop`. */
export interface RecordedActionPosts {
  names: string[];
  stop: () => void;
}

/** Prepare in chat in the Start mission sheet's ticket row, and the stub behind it. */
export class MissionPreparationDriver {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly start: MissionStartDriver;

  constructor(props: z.input<typeof missionPreparationDriverPropsSchema>) {
    const parsed = missionPreparationDriverPropsSchema.parse(props);
    this.page = parsed.page;
    this.missionControl = parsed.missionControl;
    this.start = new MissionStartDriver(parsed);
  }

  async preparation(name: PreparationScenario): Promise<void> {
    await this.post(`/objectives/__stub/preparation?name=${name}`);
  }

  async answerPrepare(name: PrepareScenario): Promise<void> {
    await this.post(`/objectives/__stub/mission-prepare?name=${name}`);
  }

  button(): Locator {
    return this.start
      .ticketRow()
      .getByRole('button', { name: 'Prepare in chat' });
  }

  repositorySelect(): Locator {
    return this.start.ticketRow().getByRole('combobox', { name: 'Repository' });
  }

  /** Picks the first repository offered, once the list is there, and answers its name. */
  async pickRepository(): Promise<string> {
    const options = this.repositorySelect().locator('option');
    await expect(options).not.toHaveCount(0);
    const [, first = ''] = await options.allTextContents();
    const repository = first.trim();
    await this.repositorySelect().selectOption(repository);
    return repository;
  }

  /** Puts the signed-in person in no workspace of theirs, or back in their own one. */
  async workspaces(
    name: 'no-active-workspace' | 'one-workspace',
  ): Promise<void> {
    await this.post(`/api/workspaces/__stub/scenario?name=${name}`);
  }

  trackerLink(): Locator {
    return this.start.ticketRow().getByRole('link', { name: 'Open on GitHub' });
  }

  /** The repository list ends before the blocked row's status pill begins. */
  async expectListAbovePill(): Promise<void> {
    const list = await this.repositorySelect().boundingBox();
    const pill = await this.blockedPill().boundingBox();
    expect((list?.y ?? 0) + (list?.height ?? 0)).toBeLessThanOrEqual(
      pill?.y ?? 0,
    );
  }

  /** The blocked row's status pill and the button are centred on one line. */
  async expectButtonOnPillLine(): Promise<void> {
    const pill = await this.blockedPill().boundingBox();
    const button = await this.button().boundingBox();
    expect((pill?.y ?? 0) + (pill?.height ?? 0) / 2).toBeCloseTo(
      (button?.y ?? 0) + (button?.height ?? 0) / 2,
      0,
    );
  }

  /** The form actions the browser posts from here, by name. */
  recordPosts(): RecordedActionPosts {
    const names: string[] = [];
    const record = (request: Request): void => {
      if (request.method() !== 'POST') return;
      const name = /\/(startMission|prepareMission)/u.exec(request.url())?.[1];
      if (name !== undefined) names.push(name);
    };
    this.page.on('request', record);
    return { names, stop: () => this.page.off('request', record) };
  }

  /**
   * Counts the forms submitted from here, whichever they are. A form is submitted while the key
   * or click that does it is handled, so the count is settled once that has returned.
   */
  async countSubmits(): Promise<() => Promise<number>> {
    const submits = await this.page.evaluateHandle(() => {
      const heard = { count: 0 };
      document.addEventListener(
        'submit',
        () => {
          heard.count += 1;
        },
        true,
      );
      return heard;
    });
    return () => submits.evaluate(({ count }) => count);
  }

  /**
   * Holds the browser's readiness questions, or the posts of one form action, back until the
   * returned call lets them through.
   */
  async hold(
    what: 'readiness' | 'startMission' | 'prepareMission',
  ): Promise<() => Promise<void>> {
    const part = what === 'readiness' ? '/mission/readiness?' : `/${what}`;
    const matches = (url: URL): boolean => url.href.includes(part);
    const held = Promise.withResolvers<void>();
    const continued: Promise<void>[] = [];
    await this.page.route(matches, (route) => {
      const done = held.promise.then(() => route.continue());
      continued.push(done);
      return done;
    });
    return async () => {
      held.resolve();
      await Promise.all(continued);
      await this.page.unroute(matches);
    };
  }

  private blockedPill(): Locator {
    return this.start.ticketRow().getByText('Blocked', { exact: true });
  }

  private async post(path: string): Promise<void> {
    const response = await this.page.request.post(
      `${this.missionControl}${path}`,
    );
    if (!response.ok()) {
      throw new Error(`POST ${path} answered ${response.status()}`);
    }
  }
}
