import type { Page } from '@playwright/test';
import { z } from 'zod';

const activityDriverPropsSchema = z.object({
  page: z.custom<Page>(),
  missionControl: z.url(),
});

/** Picks what the stub's Mission Control says the person's agents published for the Public launch initiative, and announces changes to it. */
export class ActivityDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: z.input<typeof activityDriverPropsSchema>) {
    const valid = activityDriverPropsSchema.parse(props);
    this.page = valid.page;
    this.missionControl = valid.missionControl;
  }

  async pick(
    name: 'none' | 'published' | 'commented' | 'asked-more' | 'shared-item',
  ) {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/activity?name=${name}`,
    );
  }

  async questionClosed(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/question-closed`,
    );
  }

  async commentsChanged(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/artifact-comments-changed`,
    );
  }
}
