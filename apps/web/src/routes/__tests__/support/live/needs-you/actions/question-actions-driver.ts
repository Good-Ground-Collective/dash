import { expect, type Locator } from '@playwright/test';
import { StubAskActions } from './stub-ask-actions.ts';

/** The action links on a question card, as the person sees them. */
export class QuestionActionsDriver {
  static links(dialog: Locator): Locator {
    return dialog.locator('[data-part="question-action"]');
  }

  /** Checks each stubbed action is a link with its label and address that opens in a new tab, above the options. */
  static async expectShown(dialog: Locator): Promise<void> {
    const links = QuestionActionsDriver.links(dialog);
    await expect(links).toHaveCount(StubAskActions.ACTIONS.length);
    for (const [index, action] of StubAskActions.ACTIONS.entries()) {
      const link = links.nth(index);
      await expect(link).toContainText(action.label);
      await expect(link).toHaveAttribute('href', action.url);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    const first = await links.first().boundingBox();
    const options = await dialog.locator('ul.options').boundingBox();
    expect(first?.y).toBeLessThan(options?.y ?? 0);
  }

  /** Checks every action is at least 44px tall and inside a viewport `width` wide. */
  static async expectFits(props: {
    dialog: Locator;
    width: number;
  }): Promise<void> {
    for (const link of await QuestionActionsDriver.links(props.dialog).all()) {
      const box = await link.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        props.width,
      );
    }
  }
}
