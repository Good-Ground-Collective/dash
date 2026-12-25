import { expect, type Locator } from '@playwright/test';
import { z } from 'zod';

export const fieldMappingSectionPropsSchema = z.object({
  region: z.custom<Locator>(),
});

/** One organization's or space's Priority and due date section, as a person works it. */
export class FieldMappingSection {
  private readonly region: Locator;

  constructor(props: z.input<typeof fieldMappingSectionPropsSchema>) {
    this.region = fieldMappingSectionPropsSchema.parse(props).region;
  }

  /** Opens the section without waiting for its fields, for when they can't be listed. */
  async expand(): Promise<void> {
    await this.region.locator('summary').click();
  }

  /** Opens the section and waits for its fields to be listed. */
  async open(): Promise<void> {
    await this.expand();
    await expect(this.select('Priority field')).toBeEnabled();
  }

  row(label: string): Locator {
    return this.region.locator(`li[data-row="${label}"]`);
  }

  select(label: string): Locator {
    return this.row(label).getByRole('combobox');
  }

  reset(label: string): Locator {
    return this.row(label).getByRole('button', { name: /Reset to default/u });
  }

  retry(label: string): Locator {
    return this.row(label).getByRole('button', { name: 'Try again' });
  }

  /** Picks the row's option and waits for it to be saved as the person's own. */
  async choose(label: string, option: string): Promise<void> {
    await this.select(label).selectOption(option);
    await expect(this.reset(label)).toBeVisible();
  }

  /** Resets the row and waits for Reset to go away. */
  async clear(label: string): Promise<void> {
    await this.reset(label).click();
    await expect(this.reset(label)).toHaveCount(0);
  }

  /** The select keeps a tap target's width on its own line, with Reset and Try again below it. */
  async expectButtonsBelow(label: string): Promise<void> {
    const select = await this.select(label).boundingBox();
    const bottom = (select?.y ?? Infinity) + (select?.height ?? 0);

    expect(select?.width ?? 0).toBeGreaterThanOrEqual(44);
    for (const button of [this.reset(label), this.retry(label)]) {
      const box = await button.boundingBox();
      expect(box?.y ?? 0).toBeGreaterThanOrEqual(bottom);
    }
  }

  /** The row's text sits on top, then its select on the left and Reset on the right. */
  async expectStacked(label: string): Promise<void> {
    const name = await this.row(label).locator('label').boundingBox();
    const select = await this.select(label).boundingBox();
    const reset = await this.reset(label).boundingBox();

    expect(select?.y ?? 0).toBeGreaterThan(name?.y ?? Infinity);
    expect(reset?.x ?? 0).toBeGreaterThan(
      (select?.x ?? Infinity) + (select?.width ?? 0),
    );
    expect(reset?.y ?? 0).toBeLessThan(
      (select?.y ?? 0) + (select?.height ?? 0),
    );
  }
}
