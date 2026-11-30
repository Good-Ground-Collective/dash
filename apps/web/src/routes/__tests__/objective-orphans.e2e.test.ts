import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { HomeLayout } from './support/objectives/home-layout.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Drives the stub's orphaned objectives and finds them on home. */
class Orphans {
  static panel(): Locator {
    return page.getByRole('region', { name: 'Today’s focus' });
  }

  static async orphan(id: string, title?: string): Promise<void> {
    const named =
      title === undefined ? '' : `&title=${encodeURIComponent(title)}`;
    await page.request.post(
      `${missionControl}/objectives/__stub/orphan?id=${id}${named}`,
    );
  }

  static orphanRow(id: string): Locator {
    return Orphans.panel().locator(`#orphan-${id}`);
  }

  static async openPicker(id: string): Promise<Locator> {
    await Orphans.orphanRow(id)
      .getByRole('button', { name: /^Move to…/u })
      .click();
    const picker = page.getByRole('dialog', { name: 'Move to…' });
    await expect(picker).toBeVisible();
    return picker;
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/scenario?name=linked`,
  );
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
  await page.request.post(
    `${missionControl}/objectives/__stub/scenario?name=populated`,
  );
});

test('an orphaned objective is listed with what Dash still holds, and Delete removes it', async () => {
  await Orphans.orphan('PVT_deleted', 'Old roadmap');
  await page.goto('/');

  const row = Orphans.orphanRow('PVT_deleted');
  await expect(
    Orphans.panel().getByRole('heading', {
      name: 'No longer in your trackers',
    }),
  ).toBeVisible();
  await expect(row).toContainText('Old roadmap');
  await expect(row).toContainText('Parked · Priority P2');

  await row.getByRole('button', { name: /^Delete/u }).click();

  await expect(row).toHaveCount(0);
});

test('Leave as is keeps the orphan and stops offering to leave it', async () => {
  await Orphans.orphan('PVT_kept');
  await page.goto('/');

  const row = Orphans.orphanRow('PVT_kept');
  await expect(row).toContainText('An objective');
  await row.getByRole('button', { name: /^Leave as is/u }).click();

  await expect(row).toContainText('Left as it is');
  await expect(row.getByRole('button', { name: /^Leave as is/u })).toHaveCount(
    0,
  );
  await page.reload();
  await expect(Orphans.orphanRow('PVT_kept')).toContainText('Left as it is');
});

test('Move to… lists initiatives and epics, and moving settings onto one removes the orphan', async () => {
  await Orphans.orphan('PVT_moved', 'Moved roadmap');
  await page.goto('/');

  const picker = await Orphans.openPicker('PVT_moved');
  const targets = picker.getByRole('list', { name: 'Initiatives and epics' });
  await expect(targets).toContainText('Public launch');
  await expect(targets).toContainText('Sign-in with passkeys');
  await picker
    .getByRole('button', { name: /^Docs refresh Initiative$/u })
    .click();

  await expect(picker).toHaveCount(0);
  await expect(Orphans.orphanRow('PVT_moved')).toHaveCount(0);
  await page.goto('/?show=parked');
  await expect(Orphans.panel()).toContainText('Docs refresh');
});

test('a target that already has settings of its own is refused in the picker', async () => {
  await page.request.patch(`${missionControl}/objectives/PVT_launch/overlay`, {
    data: { parked: true },
  });
  await Orphans.orphan('PVT_refused', 'Refused roadmap');
  await page.goto('/');

  const picker = await Orphans.openPicker('PVT_refused');
  await picker
    .getByRole('button', { name: /^Public launch Initiative$/u })
    .click();

  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(picker.getByRole('alert')).toContainText(
    'already has settings of its own',
  );
  await expect(Orphans.orphanRow('PVT_refused')).toHaveCount(1);

  await picker.getByRole('button', { name: 'Cancel' }).click();

  await expect(picker).toHaveCount(0);
  await expect(Orphans.orphanRow('PVT_refused').getByRole('alert')).toHaveCount(
    0,
  );
});

test.describe('a delete or keep that fails', () => {
  for (const [label, name] of [
    ['Delete', /^Delete/u],
    ['Leave as is', /^Leave as is/u],
  ] as const) {
    test(`${label} shows one alert on the row and none in the picker`, async () => {
      const id = `PVT_vanished_${label === 'Delete' ? 'delete' : 'keep'}`;
      await Orphans.orphan(id, 'Vanishing roadmap');
      await page.goto('/');
      await page.request.post(
        `${missionControl}/objectives/__stub/vanish?id=${id}`,
      );

      const row = Orphans.orphanRow(id);
      await row.getByRole('button', { name }).click();

      await expect(page.getByRole('alert')).toHaveCount(1);
      await expect(row.getByRole('alert')).toContainText('already settled');

      const picker = await Orphans.openPicker(id);
      await expect(picker.getByRole('alert')).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveCount(1);
      await picker.getByRole('button', { name: 'Cancel' }).click();
    });
  }
});

test('a move onto a target whose tracker sets the priority says what Dash left behind', async () => {
  await Orphans.orphan('PVT_dropped', 'Dropped roadmap');
  await page.goto('/');

  const picker = await Orphans.openPicker('PVT_dropped');
  await picker.getByRole('button', { name: /^Sign-in with passkeys/u }).click();

  await expect(Orphans.orphanRow('PVT_dropped')).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'Moved.' }),
  ).toHaveText(
    'Moved. Its tracker already sets the priority, so Dash didn’t carry that over.',
  );
});

test('a move that drops nothing shows no such message', async () => {
  await Orphans.orphan('PVT_clean', 'Clean roadmap');
  await page.goto('/');

  const picker = await Orphans.openPicker('PVT_clean');
  await picker.getByRole('button', { name: /^Billing page/u }).click();

  await expect(Orphans.orphanRow('PVT_clean')).toHaveCount(0);
  await expect(page.getByText('Moved.')).toHaveCount(0);
});

test('the Needs you item for an orphan leads to its row on the panel', async () => {
  await page.request.post(
    `${missionControl}/api/needs-you/__stub/scenario?name=orphans`,
  );
  await Orphans.orphan('PVT_gone', 'Old roadmap');
  await page.goto('/');

  await page.getByRole('button', { name: /^Needs you, \d+ waiting$/u }).click();
  await page
    .getByRole('dialog', { name: 'Needs you' })
    .getByRole('link', { name: 'Go to objective' })
    .first()
    .click();

  await expect(page).toHaveURL(/#orphan-PVT_gone$/u);
  await expect(Orphans.orphanRow('PVT_gone')).toBeInViewport();
});

test('on a phone the orphan rows fit, their buttons are tap-sized, and Move to… fills the screen', async () => {
  await Orphans.orphan('PVT_phone', 'Phone roadmap');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const row = Orphans.orphanRow('PVT_phone');
  await expect(row).toBeVisible();
  expect(await HomeLayout.sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  for (const name of [/^Delete/u, /^Move to…/u, /^Leave as is/u]) {
    const box = await row.getByRole('button', { name }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  const picker = await Orphans.openPicker('PVT_phone');
  const bounds = await picker.boundingBox();
  expect(bounds).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
  expect(await HomeLayout.sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  const target = await picker
    .getByRole('button', { name: /^Public launch Initiative$/u })
    .boundingBox();
  expect(target?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
});
