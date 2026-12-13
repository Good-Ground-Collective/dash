import {
  type Browser,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

class Objectives {
  static async connectPopulated(): Promise<void> {
    for (const stub of ['scenario?name=linked', 'feed?name=populated']) {
      await page.request.post(
        `${missionControl}/integrations/github/__stub/${stub}`,
      );
    }
    await page.request.post(
      `${missionControl}/objectives/__stub/scenario?name=populated`,
    );
  }

  static panel(): Locator {
    return page.getByRole('region', { name: 'Today’s focus' });
  }

  static titleLink(title: RegExp): Locator {
    return page
      .getByRole('heading', { level: 3, name: title })
      .getByRole('link');
  }

  static async left(link: Locator): Promise<number> {
    const box = await link.boundingBox();
    if (box === null) throw new Error('link not laid out');
    return box.x;
  }

  /** How many CSS pixels, scanning left of the link along the toggle's middle, land on this toggle. */
  static async hitWidth(toggle: Locator, link: Locator): Promise<number> {
    const toggleBox = await toggle.boundingBox();
    const linkBox = await link.boundingBox();
    if (toggleBox === null || linkBox === null) {
      throw new Error('toggle or link not laid out');
    }
    const rowMiddle = toggleBox.y + toggleBox.height / 2;
    const toggleCentre = toggleBox.x + toggleBox.width / 2;
    const scanEnd = linkBox.x;
    return page.evaluate(
      ({ scanEnd: end, rowMiddle: y, toggleCentre: centre }) => {
        const owner = document.elementFromPoint(centre, y)?.closest('button');
        let first = Number.POSITIVE_INFINITY;
        let last = Number.NEGATIVE_INFINITY;
        for (let x = 0; x < end; x += 1) {
          const hit = document.elementFromPoint(x, y)?.closest('button');
          if (owner != null && hit === owner) {
            first = Math.min(first, x);
            last = Math.max(last, x);
          }
        }
        return last < first ? 0 : last - first + 1;
      },
      { scanEnd, rowMiddle, toggleCentre },
    );
  }

  static epics(initiative: string): Locator {
    return page.getByRole('list', { name: `Epics in ${initiative}` });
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
  await Objectives.connectPopulated();
});

test('an initiative folds its epics away, keeps its title, and stays folded after a reload', async () => {
  await page.goto('/');
  const fold = Objectives.panel().getByRole('button', {
    name: 'Hide epics in Public launch',
  });
  await expect(fold).toHaveAttribute('aria-expanded', 'true');

  await fold.click();

  await expect(Objectives.epics('Public launch')).toBeHidden();
  await expect(
    Objectives.panel().getByRole('link', { name: /^Public launch/u }),
  ).toBeVisible();
  await page.reload();
  await expect(
    Objectives.panel().getByRole('button', {
      name: 'Show epics in Public launch',
    }),
  ).toHaveAttribute('aria-expanded', 'false');
  await expect(Objectives.epics('Public launch')).toBeHidden();

  await page.goto('/objectives');
  await expect(
    page.getByRole('button', { name: 'Show epics in Public launch' }),
  ).toHaveAttribute('aria-expanded', 'false');

  await page
    .getByRole('button', { name: 'Show epics in Public launch' })
    .click();
  await expect(Objectives.epics('Public launch')).toBeVisible();
});

test('at 390px the toggle hit area is at least 44px wide and stops at the title link', async () => {
  await page.setViewportSize(phone);
  await page.goto('/objectives');
  const toggle = page
    .getByRole('button', { name: /epics in Public launch$/u })
    .first();
  const link = page.getByRole('link', { name: /^Public launch/u }).first();
  await expect(toggle).toBeVisible();

  expect(await Objectives.hitWidth(toggle, link)).toBeGreaterThanOrEqual(44);
  await TapTargets.expectLeavesNeighbourClickable(toggle, link);
});

test('at 390px an epic toggle hit area is at least 44px wide', async () => {
  await page.setViewportSize(phone);
  await page.goto('/objectives');
  const epic = Objectives.epics('Public launch').getByRole('listitem').first();
  const toggle = epic.getByRole('button').first();
  await expect(toggle).toBeVisible();
  const link = epic.getByRole('link').first();

  expect(await Objectives.hitWidth(toggle, link)).toBeGreaterThanOrEqual(44);
});

for (const viewport of [desktop, phone]) {
  test(`at ${String(viewport.width)}px every initiative and epic title shares one left edge, with or without epics`, async () => {
    await page.request.post(
      `${missionControl}/objectives/__stub/scenario?name=with-jira`,
    );
    await page.setViewportSize(viewport);
    await page.goto('/objectives');
    const foldable = Objectives.titleLink(/^Public launch/u);
    const bare = Objectives.titleLink(/^Standalone epic/u);
    const epic = Objectives.epics('Public launch').getByRole('link').first();
    await expect(foldable).toBeVisible();
    await expect(bare).toBeVisible();
    await expect(
      page.getByRole('button', { name: /epics in Standalone epic$/u }),
    ).toHaveCount(0);

    const x = await Objectives.left(foldable);
    expect(Math.abs((await Objectives.left(bare)) - x)).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs((await Objectives.left(epic)) - x)).toBeLessThanOrEqual(
      0.5,
    );
  });
}

test.describe('first paint', () => {
  const launchEpics = '#epics-PVT_launch';

  /** The first response a browser with no script gets, signed in as the saved viewer, with or without the collapse cookie. */
  async function firstPaint(props: {
    browser: Browser;
    baseURL: string | undefined;
    withCookie: boolean;
  }): Promise<Page> {
    const state = await page.context().storageState();
    const cookies = state.cookies.filter(
      (cookie) =>
        props.withCookie || cookie.name !== 'dash-collapsed-initiatives',
    );
    const context = await props.browser.newContext({
      baseURL: props.baseURL ?? '',
      javaScriptEnabled: false,
      storageState: { ...state, cookies },
    });
    const fresh = await context.newPage();
    await fresh.goto('/objectives');
    return fresh;
  }

  test('a collapsed initiative is rendered collapsed before any script runs, and without the cookie everything is expanded', async ({
    browser,
    baseURL,
  }) => {
    await page.setViewportSize(desktop);
    await page.goto('/objectives');
    await page
      .getByRole('button', { name: 'Hide epics in Public launch' })
      .click();
    await expect(Objectives.epics('Public launch')).toBeHidden();

    const folded = await firstPaint({ browser, baseURL, withCookie: true });
    await expect(
      folded.getByRole('button', { name: 'Show epics in Public launch' }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(folded.locator(launchEpics)).toBeHidden();
    await expect(folded.locator(launchEpics)).toHaveAttribute('hidden', '');
    await expect(
      folded.getByRole('button', { name: 'Hide epics in Docs refresh' }),
    ).toHaveAttribute('aria-expanded', 'true');
    await folded.context().close();

    const open = await firstPaint({ browser, baseURL, withCookie: false });
    await expect(
      open.getByRole('button', { name: 'Hide epics in Public launch' }),
    ).toHaveAttribute('aria-expanded', 'true');
    await expect(open.locator(launchEpics)).toBeVisible();
    await open.context().close();
  });
});
