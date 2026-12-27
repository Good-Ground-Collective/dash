import { expect, type Page } from '@playwright/test';

/** A person who moves on to the Classic token field while their unlink is still running. */
export class TypingElsewhere {
  /** Waits for the confirm dialog to hand focus back before taking it. */
  static async start(page: Page): Promise<void> {
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /^Unlink GitHub account/u }),
    ).toBeDisabled();
    await TypingElsewhere.field(page).click();
    await page.keyboard.type('abc');
  }

  static async expectUninterrupted(page: Page): Promise<void> {
    await page.keyboard.type('def');
    await expect(TypingElsewhere.field(page)).toHaveValue('abcdef');
    await expect(TypingElsewhere.field(page)).toBeFocused();
  }

  private static field(page: Page) {
    return page.getByLabel('Classic token', { exact: true });
  }
}
