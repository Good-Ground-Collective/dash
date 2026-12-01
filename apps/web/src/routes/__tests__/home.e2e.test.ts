import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ProgressDriver } from './support/home/progress-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;
let progress: ProgressDriver;

/** The setup checklist card as the person sees it. */
class Card {
  static region(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'Finish setting up' });
  }

  static row(title: string): ReturnType<Page['getByRole']> {
    return Card.region().getByRole('listitem').filter({ hasText: title });
  }
}

/** Today's focus and the epics in it. */
class Focus {
  static region(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'Today’s focus' });
  }

  /** The summary row that expands an epic: the one button whose text is its title. */
  static toggle(title: string): ReturnType<Page['getByRole']> {
    return Focus.region().getByRole('button').filter({ hasText: title });
  }
}

/** Where each Home section sits on the page. */
class Sections {
  static async box(name: string) {
    return page.getByRole('region', { name, exact: true }).boundingBox();
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  progress = new ProgressDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await progress.addPasskey('this-computer');
});

test('a fresh account sees both items open, with where to do each', async () => {
  await page.goto('/');

  await expect(Card.region()).toContainText('0 of 2 done');
  await expect(Card.region()).toContainText(
    'This list disappears once everything is done.',
  );
  await expect(
    Card.row('Connect GitHub').getByRole('link', { name: 'Connect GitHub' }),
  ).toHaveAttribute('href', '/setup/github');
  await expect(
    Card.row('Create your first initiative').getByRole('link', {
      name: 'Create a Project',
    }),
  ).toHaveAttribute('href', /^https:\/\/docs\.github\.com\//u);
  await expect(Card.region().getByRole('listitem')).toHaveCount(2);
  await expect(page.getByText('Nothing here yet')).toHaveCount(0);
});

test('the card fits a phone without scrolling sideways', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(Card.region()).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('connecting GitHub ticks it off while the first initiative is still to do', async () => {
  await progress.connectGitHub();
  await progress.objectives('empty');
  await page.goto('/');

  await expect(Card.region()).toContainText('1 of 2 done');
  await expect(Card.row('Connect GitHub')).toContainText('Done');
  const card = await Card.region().boundingBox();
  const objectives = await Focus.region().boundingBox();
  expect(card?.y ?? 0).toBeLessThan(objectives?.y ?? 0);
});

test('the first initiative takes the card away', async () => {
  await progress.objectives('populated');
  await page.goto('/');

  await expect(Card.region()).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Needs you', exact: true }),
  ).toBeVisible();
});

test('a greeting with the date heads home', async () => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /^Good (morning|afternoon|evening), Ada$/u,
  );
  await expect(page.getByRole('main')).toContainText(
    /(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d{1,2} [A-Z][a-z]+/u,
  );
});

test('wide screens split home into two columns, with placeholders for what isn’t built yet', async () => {
  await progress.feed('populated');
  await page.goto('/');

  const briefing = await Sections.box('Briefing');
  const needsYou = await Sections.box('Needs you');
  const focus = await Sections.box('Today’s focus');
  const agents = await Sections.box('Agents now');
  const benches = await Sections.box('Benches');
  const since = await Sections.box('Since yesterday');

  expect(briefing?.y ?? 0).toBeLessThan(needsYou?.y ?? 0);
  expect(needsYou?.y ?? 0).toBeLessThan(focus?.y ?? 0);
  expect(needsYou?.x ?? 0).toBeLessThan(agents?.x ?? 0);
  expect(agents?.y ?? 0).toBeLessThan(benches?.y ?? 0);
  expect(benches?.y ?? 0).toBeLessThan(since?.y ?? 0);
  await expect(
    page.getByRole('region', { name: 'Benches', exact: true }),
  ).toContainText('Coming soon');
  await expect(
    page.getByRole('region', { name: 'Agents now', exact: true }),
  ).not.toContainText('Coming soon');
});

test('the briefing shows its opening, actions and closing, how fresh it is, its sources, and leaves the spend to Settings', async () => {
  await briefing.scenario('ready');
  await page.goto('/');

  const region = briefing.region();
  await expect(region).toContainText('Two things need you today');
  await expect(
    region.getByRole('link', { name: 'Add passkey sign-in' }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/api/pull/42');
  await expect(
    region.getByRole('link', { name: 'the nightly build' }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/api/actions/runs/7');
  await expect(region).toContainText('Generated 20 minutes ago');
  await expect(region).not.toContainText(/data from/i);
  await expect(region).toContainText(
    'Sources: 4 objectives · 2 review requests · 1 of your PRs · 1 failed run · 3 agents · 2 benches',
  );
  await expect(region).not.toContainText('$12.40');
  await expect(briefing.regenerate()).toBeEnabled();
});

test('a failed run leaves the last good briefing with a note', async () => {
  await briefing.scenario('failed-run');
  await page.goto('/');

  const region = briefing.region();
  await expect(region).toContainText('Two things need you today');
  await expect(region).toContainText('The model provider couldn’t be reached.');
  await expect(region).not.toContainText('The writer timed out.');
  await expect(briefing.regenerate()).toBeEnabled();
});

test('over budget keeps the briefing, says why, and turns Regenerate off', async () => {
  await briefing.scenario('over-budget');
  await page.goto('/');

  const region = briefing.region();
  await expect(region).toContainText('Two things need you today');
  await expect(region).toContainText('skipped 5 minutes ago');
  await expect(region).toContainText(
    'This month’s budget is reached, so Regenerate is off.',
  );
  await expect(region).not.toContainText('$100');
  await expect(briefing.regenerate()).toBeDisabled();
});

test('Settings reads out the estimated spend, the cap and the run count', async () => {
  await briefing.scenario('ready');
  await page.goto('/settings/briefings');

  const spend = page.getByRole('region', { name: 'AI briefing spend' });
  await expect(spend).toContainText('$12.40 of $100 this month · 37 runs');
});

test('Settings says so when Mission Control cannot send the briefing spend', async () => {
  await briefing.scenario('failing');
  await page.goto('/settings/briefings');

  await expect(
    page.getByText(
      'Mission Control didn’t send the briefing spend. Reload to try again.',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'AI briefing spend' }),
  ).toHaveCount(0);
});

test('Settings shows no briefing spend when the briefing is not set up', async () => {
  await briefing.scenario('unconfigured');
  await page.goto('/settings/briefings');

  const spend = page.getByRole('region', { name: 'AI briefing spend' });
  const title = page.getByRole('heading', { name: 'Briefing spend' });
  await expect(title).toBeVisible();
  await expect(spend).toHaveCount(0);
  await expect(page.getByText('didn’t send the briefing spend')).toHaveCount(0);
});

test('with no briefing yet the card offers Regenerate, and when it is not set up it offers nothing', async () => {
  await briefing.scenario('none');
  await page.goto('/');
  await expect(briefing.region()).toContainText('No briefing yet');
  await expect(briefing.regenerate()).toBeEnabled();

  await briefing.scenario('unconfigured');
  await page.goto('/');
  await expect(briefing.region()).toContainText('isn’t set up yet');
  await expect(briefing.region().getByRole('button')).toHaveCount(0);
});

test('when Mission Control cannot send the briefing the rest of home still loads', async () => {
  await briefing.scenario('failing');
  await page.goto('/');

  await expect(briefing.region()).toContainText('isn’t available right now');
  await expect(briefing.region().getByRole('button')).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Needs you', exact: true }),
  ).toBeVisible();
});

test('Regenerate shows each stage, then swaps in the new briefing without a reload', async () => {
  await briefing.scenario('ready');
  await page.goto('/');
  await briefing.listening();
  const region = briefing.region();

  await briefing.regenerate().click();
  await expect(region.getByRole('status')).toHaveText(/Reading your data/u);
  await expect(briefing.regenerate()).toBeDisabled();
  await expect(region.locator('[aria-busy="true"]')).toHaveCount(1);

  await briefing.control('advance');
  await expect(region.getByRole('status')).toHaveText(/Writing the briefing/u);
  await briefing.control('advance');
  await expect(region.getByRole('status')).toHaveText(/Saving the briefing/u);
  await briefing.control('advance');

  await expect(region).toContainText('Fresh read: the nightly build is green');
  await expect(region).toContainText('Generated just now');
  await expect(region).not.toContainText('Two things need you today');
  await expect(briefing.regenerate()).toBeEnabled();
  await expect(briefing.regenerate()).toBeFocused();
});

test('a run already under way when home loads shows as running and finishes into the page', async () => {
  await briefing.scenario('ready');
  await briefing.control('start');
  await page.goto('/');
  await briefing.listening();
  const region = briefing.region();

  await expect(briefing.regenerate()).toBeDisabled();
  await expect(briefing.regenerate()).toHaveText('Regenerating…');

  await briefing.control('advance');
  await expect(region.getByRole('status')).toHaveText(/Writing the briefing/u);
  await briefing.control('advance');
  await briefing.control('advance');
  await expect(region).toContainText('Fresh read');
  await expect(briefing.regenerate()).toBeEnabled();
});

test('the card re-reads when the tab becomes visible again and after the stream reconnects', async () => {
  await briefing.scenario('ready');
  await page.goto('/');
  await briefing.listening();
  await expect(briefing.region()).toContainText('Two things need you today');

  await briefing.control('replace');
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(briefing.region()).toContainText('Fresh read');

  await briefing.scenario('ready');
  await page.goto('/');
  await briefing.listening();
  await briefing.control('replace');
  await briefing.control('drop');
  await expect(briefing.region()).toContainText('Fresh read');
});

test('a phone stacks every section in one column', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const needsYou = await Sections.box('Needs you');
  const agents = await Sections.box('Agents now');
  expect(agents?.x).toBe(needsYou?.x);
  expect(agents?.y ?? 0).toBeGreaterThan(needsYou?.y ?? 0);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('epics start collapsed and expand to show what comes next', async () => {
  await page.goto('/');

  const passkeys = Focus.toggle('Sign-in with passkeys');
  await expect(passkeys).toHaveAttribute('aria-expanded', 'false');
  await expect(passkeys).toContainText('P1');
  await expect(passkeys).toContainText('4 of 6 done');
  await expect(passkeys).toContainText('Due 4 Dec');
  await expect(Focus.region()).not.toContainText(
    'Next Rate-limit sign-in attempts',
  );

  await passkeys.click();
  await expect(passkeys).toHaveAttribute('aria-expanded', 'true');
  const epic = Focus.region().locator('[data-objective="E_passkeys"]');
  await expect(epic).toContainText('Next Rate-limit sign-in attempts');
  await expect(
    epic.getByRole('link', { name: /^Open on GitHub/u }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/api/issues/10');
  await expect(Focus.toggle('Billing page')).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await passkeys.click();
  await expect(passkeys).toHaveAttribute('aria-expanded', 'false');
  await expect(epic).not.toContainText('Next Rate-limit sign-in attempts');
});

test('a signed-out visitor sees no card', async () => {
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /^Good (morning|afternoon|evening)$/u,
  );
  await expect(Card.region()).toHaveCount(0);
});
