import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;

const firstPull = /Drop the legacy export job/u;

/** The first review queue row, driven with touch events. */
class Queue {
  static row(): ReturnType<Page['locator']> {
    return page.locator('[data-claims-touch]', { hasText: firstPull });
  }

  /** Drags a finger across the first row with touch events, from the middle of it by `dx` and `dy`. */
  static async drag(props: {
    dx: number;
    dy: number;
    release: boolean;
    /** Also dispatches a click on the row's link straight after letting go, as a browser does. Resolves to whether that click reached the link, where the browser would follow it. */
    click?: boolean;
  }): Promise<boolean> {
    return Queue.row().evaluate((row, { dx, dy, release, click }) => {
      const box = row.getBoundingClientRect();
      const startX = box.left + box.width / 2;
      const startY = box.top + box.height / 2;

      const touchAt = (x: number, y: number): Touch =>
        new Touch({ identifier: 1, target: row, clientX: x, clientY: y });
      const fire = (type: string, touches: Touch[]): void => {
        row.dispatchEvent(
          new TouchEvent(type, {
            touches,
            changedTouches: [touchAt(startX, startY)],
            bubbles: true,
            cancelable: true,
          }),
        );
      };

      fire('touchstart', [touchAt(startX, startY)]);
      for (const step of [0.25, 0.5, 1]) {
        fire('touchmove', [touchAt(startX + dx * step, startY + dy * step)]);
      }
      if (release) fire('touchend', []);

      if (release && click === true) {
        const link = row.querySelector('a');
        if (link === null) throw new Error('The row has no link to click.');
        let reached = false;
        link.addEventListener(
          'click',
          (event) => {
            reached = true;
            event.preventDefault();
          },
          { once: true },
        );
        link.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true }),
        );
        return reached;
      }
      return false;
    }, props);
  }

  /** Lands a second finger on the first row while the first is still down. */
  static async secondFinger(): Promise<void> {
    await Queue.row().evaluate((row) => {
      const box = row.getBoundingClientRect();
      const touchAt = (id: number): Touch =>
        new Touch({
          identifier: id,
          target: row,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2,
        });
      row.dispatchEvent(
        new TouchEvent('touchstart', {
          touches: [touchAt(1), touchAt(2)],
          changedTouches: [touchAt(2)],
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  }

  static async swipeX(): Promise<number> {
    return Queue.row().evaluate(
      (row) => new DOMMatrix(getComputedStyle(row).transform).m41,
    );
  }

  /** How far the row is from rest, whichever way it is pulled. */
  static async swipeDistance(): Promise<number> {
    return Math.abs(await Queue.swipeX());
  }

  /** Where the row has been told to sit, which the transition then eases toward. */
  static async targetDistance(): Promise<number> {
    return Queue.row().evaluate((row) =>
      Math.abs(Number.parseFloat(row.style.getPropertyValue('--swipe-x'))),
    );
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    hasTouch: true,
  });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
});

test('on a phone a horizontal swipe past the threshold opens the snooze sheet, in either direction, without opening the pull request', async () => {
  await page.setViewportSize(phone);
  await page.goto('/github?tab=review');
  await page.locator('.queue[data-ready]').waitFor();

  await Queue.drag({ dx: 40, dy: 3, release: false });
  await expect.poll(Queue.swipeX).toBeGreaterThan(30);
  expect(await Queue.overflow()).toBeLessThanOrEqual(0);
  await Queue.drag({ dx: 40, dy: 3, release: true });
  await expect.poll(Queue.swipeX).toBeLessThan(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await Queue.drag({ dx: -100, dy: 4, release: true });
  const sheet = page.getByRole('dialog', { name: 'Snooze' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Drop the legacy export job');
  await expect(page).toHaveURL(/tab=review/u);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(Queue.swipeDistance).toBeLessThan(1);

  await Queue.drag({ dx: 100, dy: 4, release: true });
  await expect(sheet).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/tab=review/u);
});

test('on a phone the row only holds aside for the swipe that opened the sheet', async () => {
  await page.setViewportSize(phone);
  await page.goto('/github?tab=review');
  await page.locator('.queue[data-ready]').waitFor();

  await Queue.drag({ dx: -100, dy: 4, release: true });
  const sheet = page.getByRole('dialog', { name: 'Snooze' });
  await expect(sheet).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);

  await page.getByRole('button', { name: /^Snooze Drop the legacy/u }).tap();
  await expect(sheet).toBeVisible();
  expect(await Queue.targetDistance()).toBeLessThan(1);
  await page.getByRole('button', { name: 'Cancel' }).click();
});

test('on a phone the click that trails a swipe does not open the pull request', async () => {
  await page.setViewportSize(phone);
  await page.goto('/github?tab=review');
  await page.locator('.queue[data-ready]').waitFor();

  const reachedLink = await Queue.drag({
    dx: 40,
    dy: 3,
    release: true,
    click: true,
  });

  expect(reachedLink).toBe(false);
  await expect(page).toHaveURL(/tab=review/u);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('on a phone a second finger mid-drag springs the row back without the sheet', async () => {
  await page.setViewportSize(phone);
  await page.goto('/github?tab=review');
  await page.locator('.queue[data-ready]').waitFor();

  await Queue.drag({ dx: -100, dy: 4, release: false });
  await expect.poll(Queue.swipeX).toBeLessThan(-30);
  await Queue.secondFinger();
  await expect.poll(Queue.swipeX).toBeGreaterThan(-1);
  await Queue.drag({ dx: 0, dy: 0, release: true });

  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('on a phone a vertical drag never moves the row or opens the sheet', async () => {
  await page.setViewportSize(phone);
  await page.goto('/github?tab=review');
  await page.locator('.queue[data-ready]').waitFor();

  await Queue.drag({ dx: 6, dy: 120, release: false });
  expect(await Queue.swipeX()).toBe(0);
  await Queue.drag({ dx: 6, dy: 120, release: true });

  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await Queue.swipeX()).toBe(0);
});
