import { expect, type APIRequestContext, type Locator } from '@playwright/test';
import { z } from 'zod';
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

  /** In Public launch, active, done, parked and no-priority rows share title, bar and count columns, each priority chip fits its slot beside its title, and a done row is as tall as an active one. */
  static async publicLaunchSharedGrid(panel: Locator): Promise<void> {
    const geometries = await EpicGeometries.measure(panel, 'Public launch');
    const withBars = geometries.filter(({ trackX }) => trackX !== undefined);
    const byTitle = (title: string) =>
      geometries.find((geometry) => geometry.title === title);

    expect(geometries.length).toBe(6);
    expect(new Set(geometries.map(({ titleX }) => titleX)).size).toBe(1);
    expect(new Set(withBars.map(({ trackX }) => trackX)).size).toBe(1);
    expect(new Set(withBars.map(({ countX }) => countX)).size).toBe(1);

    const prioritised = geometries.filter(({ hasChip }) => hasChip);
    expect(prioritised.length).toBe(3);
    for (const { title, chipInSlot, chipBesideTitle } of prioritised) {
      expect(chipInSlot, `${title} chip inside its priority slot`).toBe(true);
      expect(chipBesideTitle, `${title} beside its chip`).toBe(true);
    }
    expect(byTitle('Retire the legacy login')?.rowHeight).toBe(
      byTitle('Sign-in with passkeys')?.rowHeight,
    );
  }

  /** Done and parked marks sit on their own rows, and those rows' titles are lighter and muted against an active one. */
  static async statusAndMuting(panel: Locator): Promise<void> {
    const toggle = (title: string) =>
      panel.getByRole('button').filter({ hasText: title });
    const marks = (title: string, label: 'Done' | 'Parked') =>
      toggle(title).getByText(label, { exact: true });
    await expect(marks('Partner portal', 'Parked')).toHaveCount(1);
    await expect(marks('Partner portal', 'Done')).toHaveCount(0);
    for (const title of [
      'Retire the legacy login',
      'Agentic communication standards package',
    ]) {
      await expect(marks(title, 'Done')).toHaveCount(1);
      await expect(marks(title, 'Parked')).toHaveCount(0);
    }
    await expect(marks('Sign-in with passkeys', 'Done')).toHaveCount(0);
    await expect(marks('Sign-in with passkeys', 'Parked')).toHaveCount(0);

    const active = await EpicGeometries.titleStyle(
      panel,
      'Sign-in with passkeys',
    );
    for (const title of ['Retire the legacy login', 'Partner portal']) {
      const quiet = await EpicGeometries.titleStyle(panel, title);
      expect(quiet.weight, `${title} is lighter than active`).toBeLessThan(
        active.weight,
      );
      expect(quiet.color, `${title} is muted`).not.toBe(active.color);
    }
  }

  /** Saving a different Dash field on the seeded parked epic leaves its status parked. */
  static async parkedAfterSave(
    request: APIRequestContext,
    missionControl: string,
  ): Promise<void> {
    const saved = await request.patch(
      `${missionControl}/objectives/E_partners/overlay`,
      { data: { dueDate: '2027-01-01' } },
    );
    expect(saved.ok()).toBe(true);

    const listed = await request.get(
      `${missionControl}/objectives?status=active,parked`,
    );
    const body = z
      .object({
        initiatives: z.array(
          z.object({
            epics: z.array(z.object({ id: z.string(), status: z.string() })),
          }),
        ),
      })
      .parse(await listed.json());
    expect(body.initiatives.flatMap(({ epics }) => epics)).toContainEqual({
      id: 'E_partners',
      status: 'parked',
    });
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
