import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { z } from 'zod';
import { EpicGeometries } from './epic-geometry.ts';

/** Layout assertions for the focus rows: rings, pills and actions alignment, and the grid columns. */
export class FocusLayoutChecks {
  /** In Public launch, active, done, parked and no-priority rows share title, ring and menu columns, pills sit under their title, and a done row is as tall as an active one. */
  static async publicLaunchSharedGrid(panel: Locator): Promise<void> {
    const geometries = await EpicGeometries.measure(panel, 'Public launch');
    const byTitle = (title: string) =>
      geometries.find((geometry) => geometry.title === title);

    expect(geometries.length).toBe(6);
    expect(new Set(geometries.map(({ titleX }) => titleX)).size).toBe(1);
    expect(new Set(geometries.map(({ ringCentreX }) => ringCentreX)).size).toBe(
      1,
    );
    expect(new Set(geometries.map(({ menuX }) => menuX)).size).toBe(1);

    const pilled = geometries.filter(({ hasBadges }) => hasBadges);
    expect(pilled.length).toBeGreaterThanOrEqual(4);
    for (const { title, badgesOffset } of pilled) {
      expect(badgesOffset, `${title} pills align with its title`).toBe(0);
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
      'Onboarding Checklist: Welcome Reminder Emails',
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

  /** An initiative's ring carries its figures in its name, and no dot counts or bar sit on its row. */
  static async initiativeRing(panel: Locator, id: string): Promise<void> {
    const head = panel.locator(`[data-objective="${id}"] > .head`);
    await expect(head.getByRole('button', { name: /^100 done/u })).toHaveCount(
      1,
    );
    await expect(
      head.locator('.progress, .counts, [data-count], .segment'),
    ).toHaveCount(0);
  }

  /** Epic rings share a centre and a size, pills sit under their title, and actions buttons share a left edge. */
  static async alignment(panel: Locator): Promise<void> {
    const rings = await EpicGeometries.ringLayout(panel);
    expect(rings.count).toBeGreaterThanOrEqual(4);
    expect(rings.centres, 'rings share a centre').toBe(1);
    expect(rings.sizes, 'rings share a size').toBe(1);

    const passkeys = await EpicGeometries.of(panel, 'Sign-in with passkeys');
    expect(passkeys?.badgesOffset, 'pills align with the title').toBe(0);

    const withDue = await EpicGeometries.menuX(panel, 'Refresh API reference');
    expect(withDue).toBeDefined();
    for (const title of ['Publish the changelog', 'Rewrite the guides']) {
      expect(await EpicGeometries.menuX(panel, title)).toBe(withDue);
    }
  }

  /** At each width a row with no pills is no taller than one with a pill row under its title. */
  static async pillRowsAddHeight(props: {
    page: Page;
    rows: Locator;
  }): Promise<void> {
    for (const width of [1024, 900, 390]) {
      await props.page.setViewportSize({ width, height: 800 });
      const plain = await EpicGeometries.rowHeight(
        props.rows,
        'Publish the changelog',
      );
      const pilled = await EpicGeometries.rowHeight(
        props.rows,
        'Refresh API reference',
      );
      expect(plain, `no-pill row at ${String(width)}px`).toBeLessThanOrEqual(
        pilled ?? 0,
      );
    }
  }
}
