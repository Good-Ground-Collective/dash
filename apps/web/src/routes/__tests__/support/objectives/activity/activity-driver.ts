import type { Page } from '@playwright/test';

/** Picks what the stub's Mission Control says the person's agents published for the Public launch initiative, and announces changes to it. */
export class ActivityDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: { page: Page; missionControl: string }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
  }

  async pick(name: 'none' | 'published' | 'commented' | 'asked-more') {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/activity?name=${name}`,
    );
  }

  async commentsChanged(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/artifact-comments-changed`,
    );
  }
}
