import { expect, type Page } from '@playwright/test';
import type { QuestionStackDriver } from '#support/live/needs-you/question-stack-driver.ts';

/** The artifact sheet, opened from a question card and answered by tapping and typing, as the person sees it. Only a phone's Open leads to the sheet, so the card is opened at phone width and the page is widened again once the sheet is up, which is how the drawer is looked at. */
export class ArtifactSheetDriver {
  private readonly page: Page;
  private readonly stack: QuestionStackDriver;

  constructor(props: { page: Page; stack: QuestionStackDriver }) {
    this.page = props.page;
    this.stack = props.stack;
  }

  dialog(): ReturnType<Page['getByRole']> {
    return this.page.getByRole('dialog', { name: /^Sheet: / });
  }

  frame(): ReturnType<Page['frameLocator']> {
    return this.page.frameLocator('iframe[title^="Benches layout"]');
  }

  tab(name: string): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('tab', { name });
  }

  pick(name: string): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('button', { name });
  }

  send(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('button', { name: /^Send( to \w+)?$/u });
  }

  status(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('status').first();
  }

  async open(
    scenario = 'mockups',
    options: { frame: boolean } = { frame: true },
  ): Promise<void> {
    await this.stack.open('ok', scenario);
    const wide = this.page.viewportSize();
    await this.page.setViewportSize({ width: 390, height: 844 });
    await this.stack
      .dialog()
      .getByRole('button', { name: 'Open', exact: true })
      .click();
    await expect(this.dialog()).toBeVisible();
    if (wide !== null) await this.page.setViewportSize(wide);
    if (options.frame) {
      await expect(this.frame().getByRole('heading')).toBeVisible();
    }
  }

  async overflow(): Promise<number> {
    return this.stack.overflow();
  }
}
