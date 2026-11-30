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

  /** Active, done, parked and no-priority rows share title, bar and count columns, and a done row is no taller than an active one. */
  static async sharedGrid(panel: Locator, initiative: string): Promise<void> {
    const geometries = await EpicGeometries.measure(panel, initiative);
    const withBars = geometries.filter(({ trackX }) => trackX !== undefined);
    const byTitle = (title: string) =>
      geometries.find((geometry) => geometry.title === title);

    expect(geometries.length).toBe(6);
    expect(new Set(geometries.map(({ titleX }) => titleX)).size).toBe(1);
    expect(new Set(withBars.map(({ trackX }) => trackX)).size).toBe(1);
    expect(new Set(withBars.map(({ countX }) => countX)).size).toBe(1);

    for (const title of ['Retire the legacy login', 'Partner portal']) {
      expect(byTitle(title)?.chipBesideTitle, `${title} beside its chip`).toBe(
        true,
      );
    }
    expect(byTitle('Retire the legacy login')?.rowHeight).toBe(
      byTitle('Sign-in with passkeys')?.rowHeight,
    );
  }

  /** An initiative's three-figure count fits its box, and the fit check fails once the box is squeezed. */
  static async initiativeCountFits(panel: Locator, id: string): Promise<void> {
    const count = await EpicGeometries.initiativeCount(panel, id);
    expect(count.text).toBe('100 of 120 done');
    expect(count.fits, 'a 3-figure count stays inside its progress box').toBe(
      true,
    );

    const label = panel.locator(
      `[data-objective="${id}"] .head .progress .label`,
    );
    await label.evaluate((node) => {
      node.setAttribute('style', 'max-width: 1px');
    });
    expect((await EpicGeometries.initiativeCount(panel, id)).fits).toBe(false);
    await label.evaluate((node) => node.removeAttribute('style'));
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
