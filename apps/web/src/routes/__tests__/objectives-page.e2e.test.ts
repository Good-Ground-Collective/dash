import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { HomeLayout } from './support/objectives/home-layout.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const minimumTapTarget = 44;

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let events: BriefingDriver;

/** Drives the stub's objectives and finds things on the Objectives page. */
class ObjectivesPage {
  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/objectives/__stub/scenario?name=${name}`,
    );
  }

  static async connectGithub(): Promise<void> {
    for (const stub of ['scenario?name=linked', 'feed?name=populated']) {
      await page.request.post(
        `${missionControl}/integrations/github/__stub/${stub}`,
      );
    }
  }

  static async open(query = ''): Promise<void> {
    await page.request.post(`${missionControl}/objectives/__stub/clear-filter`);
    await page.goto(`/objectives${query}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Objectives' }),
    ).toBeVisible();
  }

  static main(): Locator {
    return page.getByRole('region', { name: 'Objectives', exact: true });
  }

  static initiativeTitles(): Locator {
    return ObjectivesPage.main()
      .getByRole('region', { name: 'Initiatives' })
      .getByRole('heading', { level: 3 });
  }

  static epics(initiative: string): Locator {
    return page.getByRole('list', { name: `Epics in ${initiative}` });
  }

  static epicToggle(title: string): Locator {
    return ObjectivesPage.main().getByRole('button').filter({ hasText: title });
  }

  static async openMenu(title: string): Promise<Locator> {
    await page.getByRole('button', { name: `Change ${title}` }).click();
    return page.getByRole('dialog');
  }

  /** Visible links and buttons shorter than a finger's tap target, named by their text. */
  static async smallControls(): Promise<string[]> {
    return page.evaluate((minimum) => {
      const controls = document.querySelectorAll<HTMLElement>(
        'main a, main button, main input, main select, header a, header button',
      );
      return [...controls].flatMap((control) => {
        const box = control.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return [];
        if (control.closest('.visually-hidden') !== null) return [];
        return box.height + 0.5 >= minimum
          ? []
          : [
              `${control.tagName.toLowerCase()} "${(control.textContent ?? '').trim().slice(0, 40)}" ${String(Math.round(box.height))}px`,
            ];
      });
    }, minimumTapTarget);
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  events = new BriefingDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the nav opens Objectives, and it is the current page', async () => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await nav.getByRole('link', { name: 'Objectives' }).click();

  await expect(page).toHaveURL(/\/objectives$/u);
  await expect(nav.getByRole('link', { name: 'Objectives' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('without GitHub, the page points to Connect GitHub and has no sync lines', async () => {
  await ObjectivesPage.open();

  await expect(ObjectivesPage.main()).toContainText(
    'Connect GitHub to see your objectives',
  );
  await expect(
    ObjectivesPage.main().getByRole('link', { name: 'Connect GitHub' }),
  ).toHaveAttribute('href', '/setup/github');
  await expect(page.getByRole('list', { name: 'Last synced' })).toHaveCount(0);
});

test('while the first read runs, the page says so and the connection has not synced', async () => {
  await ObjectivesPage.connectGithub();
  await ObjectivesPage.scenario('first-sync');
  await ObjectivesPage.open();

  await expect(ObjectivesPage.main().getByRole('status')).toContainText(
    'Reading your Projects for the first time',
  );
  await expect(page.getByRole('list', { name: 'Last synced' })).toContainText(
    'Not synced yet',
  );
});

test('every followed initiative lists with source, progress, target date and a link out, epics collapsed', async () => {
  await ObjectivesPage.scenario('populated');
  await ObjectivesPage.open();

  await expect(ObjectivesPage.initiativeTitles()).toHaveText([
    /^Public launch/u,
    /^Docs refresh/u,
  ]);
  const launch = ObjectivesPage.main().locator('[data-objective="PVT_launch"]');
  const link = launch.getByRole('link', { name: /^Public launch/u });
  await expect(link).toHaveAttribute(
    'href',
    'https://github.com/orgs/acme-labs/projects/1',
  );
  await expect(link).toContainText('(opens GitHub)');
  await expect(launch).toContainText('1 of 3 done');
  await expect(launch).toContainText('Due 18 Dec');

  const epics = ObjectivesPage.epics('Public launch');
  await expect(epics.getByRole('listitem')).toHaveCount(3);
  await expect(
    ObjectivesPage.epicToggle('Sign-in with passkeys'),
  ).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('list', { name: /^Tasks in/u })).toHaveCount(0);

  await ObjectivesPage.epicToggle('Sign-in with passkeys').click();
  const tasks = page
    .getByRole('list', { name: 'Tasks in Sign-in with passkeys' })
    .getByRole('listitem');
  await expect(tasks).toHaveCount(3);
  await expect(tasks.nth(0)).toContainText('Rate-limit sign-in attempts');
  await expect(tasks.nth(0)).toContainText('ada');
  await expect(tasks.nth(0)).toContainText('To do');
  await expect(tasks.nth(2)).toContainText('Done');
});

test('each source shows when its connections last synced', async () => {
  await ObjectivesPage.open();

  const synced = page.getByRole('list', { name: 'Last synced' });
  await expect(synced).toContainText('GitHub');
  await expect(synced).toContainText('acme-labs');
  await expect(synced).toContainText('Synced 6 minutes ago');
  await expect(synced.getByRole('status')).toHaveCount(0);
});

test('a connection’s last error shows beside its sync time', async () => {
  await ObjectivesPage.scenario('sync-error');
  await ObjectivesPage.open();

  const synced = page.getByRole('list', { name: 'Last synced' });
  await expect(synced).toContainText('Synced 6 minutes ago');
  await expect(synced.getByRole('status')).toHaveText(
    'GitHub rate-limited the read.',
  );
  await expect(page.getByText('GitHub rate-limited the read.')).toHaveCount(1);
  await expect(ObjectivesPage.initiativeTitles()).toHaveCount(2);
  await ObjectivesPage.scenario('populated');
});

test('the filter shows done and parked initiatives and keeps the choice in the URL', async () => {
  await ObjectivesPage.open();
  await page.getByRole('link', { name: /^Show done/u }).click();

  await expect(page).toHaveURL(/\/objectives\?show=done$/u);
  await expect(ObjectivesPage.main()).toContainText('Private beta');

  await page.getByRole('link', { name: /^Show done/u }).click();
  await expect(page).toHaveURL(/\/objectives\?show=$/u);
  await expect(ObjectivesPage.main()).not.toContainText('Private beta');
});

test('priority and due facets combine, narrow the epics and survive a reload', async () => {
  await ObjectivesPage.open();
  await page
    .getByRole('group', { name: 'Priority' })
    .getByRole('link', { name: /^No priority/u })
    .click();
  await expect(page).toHaveURL(/\/objectives\?priority=none$/u);
  await page
    .getByRole('group', { name: 'Due' })
    .getByRole('link', { name: /^No date/u })
    .click();
  await expect(page).toHaveURL(/\/objectives\?priority=none&due=none$/u);

  await expect(ObjectivesPage.initiativeTitles()).toHaveText([
    /^Public launch/u,
    /^Docs refresh/u,
  ]);
  await expect(
    ObjectivesPage.epics('Public launch').getByRole('listitem'),
  ).toHaveCount(1);
  await expect(ObjectivesPage.epics('Public launch')).toContainText(
    'Status page',
  );
  await expect(ObjectivesPage.epics('Docs refresh')).not.toContainText(
    'Refresh API reference',
  );

  await page.reload();
  await expect(page).toHaveURL(/\/objectives\?priority=none&due=none$/u);
  await expect(
    page
      .getByRole('group', { name: 'Priority' })
      .getByRole('link', { name: /^No priority/u }),
  ).toContainText('on');
  await expect(
    ObjectivesPage.epics('Public launch').getByRole('listitem'),
  ).toHaveCount(1);
});

test('the source facet is absent with one source, and a filter that hides everything names itself', async () => {
  await ObjectivesPage.open('?source=jira&priority=P3');

  await expect(page.getByRole('group', { name: 'Source' })).toHaveCount(0);
  await expect(ObjectivesPage.main()).toContainText(
    'Nothing matches these filters',
  );
  await expect(ObjectivesPage.main()).toContainText('Priority: P3');
});

test('park, progress and priority overlays work as on Home', async () => {
  await ObjectivesPage.open();
  const menu = await ObjectivesPage.openMenu('Status page');
  await menu.getByLabel('Progress (%)').fill('40');
  await menu.getByRole('button', { name: 'Save' }).last().click();

  const status = ObjectivesPage.epics('Public launch')
    .getByRole('listitem')
    .filter({ hasText: 'Status page' });
  await expect(status).toContainText('40%');

  const prioritising = await ObjectivesPage.openMenu('Status page');
  await prioritising.getByLabel('Priority').selectOption('P2');
  await prioritising.getByRole('button', { name: 'Save' }).first().click();
  await expect(
    ObjectivesPage.epicToggle('Status page').getByTitle('Set in Dash'),
  ).toHaveText(/^P2\s*, set in Dash$/u);

  const parking = await ObjectivesPage.openMenu('Status page');
  await parking.getByRole('button', { name: 'Park' }).click();
  await expect(ObjectivesPage.epics('Public launch')).not.toContainText(
    'Status page',
  );
  await page.getByRole('link', { name: /^Show parked/u }).click();
  await expect(status).toContainText('Parked');
  const unparking = await ObjectivesPage.openMenu('Status page');
  await unparking.getByRole('button', { name: 'Unpark' }).click();
  await expect(status).not.toContainText('Parked');
});

test('orphaned objectives list, and Delete and Move to… work as on Home', async () => {
  await page.request.post(
    `${missionControl}/objectives/__stub/orphan?id=PVT_deleted&title=Old%20roadmap`,
  );
  await page.request.post(
    `${missionControl}/objectives/__stub/orphan?id=PVT_moved&title=Moved%20roadmap`,
  );
  await ObjectivesPage.open();

  await expect(
    ObjectivesPage.main().getByRole('heading', {
      name: 'No longer in your trackers',
    }),
  ).toBeVisible();
  const deleted = ObjectivesPage.main().locator('#orphan-PVT_deleted');
  await expect(deleted).toContainText('Old roadmap');
  await deleted.getByRole('button', { name: /^Delete/u }).click();
  await expect(deleted).toHaveCount(0);

  await ObjectivesPage.main()
    .locator('#orphan-PVT_moved')
    .getByRole('button', { name: /^Move to…/u })
    .click();
  const picker = page.getByRole('dialog', { name: 'Move to…' });
  await picker
    .getByRole('button', { name: /^Docs refresh Initiative$/u })
    .click();
  await expect(picker).toHaveCount(0);
  await expect(ObjectivesPage.main().locator('#orphan-PVT_moved')).toHaveCount(
    0,
  );
});

test('the page reloads on the objectives synced event, without a reload', async () => {
  await ObjectivesPage.scenario('populated');
  await ObjectivesPage.open();
  await events.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  await expect(
    page.getByRole('list', { name: 'Last synced' }),
  ).not.toContainText('rate-limited');

  await ObjectivesPage.scenario('sync-error');
  await page.request.post(`${missionControl}/objectives/__stub/synced`);

  await expect(
    page.getByRole('list', { name: 'Last synced' }).getByRole('status'),
  ).toHaveText('GitHub rate-limited the read.');
  expect(
    await page.evaluate(() => 'stayedOnThisPage' in window),
    'the document was not reloaded',
  ).toBe(true);
  await ObjectivesPage.scenario('populated');
});

test('at 390px the page does not scroll sideways and every control is a 44px tap target', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ObjectivesPage.open('?show=parked,done');
  await ObjectivesPage.epicToggle('Sign-in with passkeys').click();
  await ObjectivesPage.epicToggle('Status page').click();
  await expect(
    page.getByRole('list', { name: 'Tasks in Status page' }),
  ).toBeVisible();

  expect(await HomeLayout.sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  expect(await ObjectivesPage.smallControls()).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });
});
