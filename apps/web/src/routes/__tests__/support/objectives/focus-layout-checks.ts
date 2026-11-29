import { expect, type Locator } from '@playwright/test';
import { EpicGeometries } from './epic-geometry.ts';

/** Layout assertions for the focus rows: progress, chip and actions alignment, and empty due dates hidden on narrow rows. */
export class FocusLayoutChecks {
  static async hiddenEmptyDueDates(
    rows: Locator,
    expectedCount: number,
  ): Promise<void> {
    const emptyDueCells = rows.locator('.due.empty');
    await expect(emptyDueCells).toHaveCount(expectedCount);
    for (const cell of await emptyDueCells.all()) {
      await expect(cell).toBeHidden();
    }
  }

  static async alignment(panel: Locator): Promise<void> {
    const tracks = await EpicGeometries.trackLayout(panel);
    expect(tracks.count).toBeGreaterThanOrEqual(4);
    expect(tracks.lefts, 'tracks share a left edge').toBe(1);
    expect(tracks.widths, 'tracks share a width').toBe(1);

    const passkeys = await EpicGeometries.of(panel, 'Sign-in with passkeys');
    expect(
      passkeys?.chipBesideTitle,
      'passkeys title sits beside its chip',
    ).toBe(true);
    expect(passkeys?.rowHeight, 'passkeys row stays one line').toBeLessThan(60);

    const withDue = await EpicGeometries.menuX(panel, 'Refresh API reference');
    expect(withDue).toBeDefined();
    for (const title of ['Publish the changelog', 'Rewrite the guides']) {
      expect(await EpicGeometries.menuX(panel, title)).toBe(withDue);
    }
  }
}
