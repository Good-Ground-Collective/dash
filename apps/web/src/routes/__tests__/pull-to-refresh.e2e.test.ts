import {
  expect,
  test,
  type Browser,
  type CDPSession,
  type Page,
} from '@playwright/test';

const phone = { width: 390, height: 844 };

class Phone {
  static async open(props: {
    browser: Browser;
    baseURL: string;
    standalone: boolean;
  }): Promise<{ page: Page; loadRequests: () => number }> {
    const context = await props.browser.newContext({
      baseURL: props.baseURL,
      viewport: phone,
      hasTouch: true,
      isMobile: true,
    });
    if (props.standalone) {
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', {
          value: true,
          configurable: true,
        });
      });
    }
    const page = await context.newPage();
    let loads = 0;
    page.on('request', (request) => {
      if (request.url().includes('__data.json')) loads += 1;
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    return { page, loadRequests: () => loads };
  }

  static async pull(props: {
    page: Page;
    fromY: number;
    distance: number;
  }): Promise<void> {
    const client: CDPSession = await props.page
      .context()
      .newCDPSession(props.page);
    const x = phone.width / 2;
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y: props.fromY }],
    });
    for (let step = 1; step <= 10; step += 1) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: props.fromY + (props.distance * step) / 10 }],
      });
    }
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  }
}

test.describe('pull to refresh in the installed app', () => {
  test('a long pull from the top re-runs the loads and shows Refreshing', async ({
    browser,
    baseURL,
  }) => {
    const { page, loadRequests } = await Phone.open({
      browser,
      baseURL: baseURL ?? '',
      standalone: true,
    });
    await page.route('**/__data.json*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.continue();
    });
    const before = loadRequests();

    await Phone.pull({ page, fromY: 300, distance: 120 });

    await expect(page.getByRole('status')).toHaveText('Refreshing');
    await expect.poll(loadRequests).toBeGreaterThan(before);
    await expect(page.getByRole('status')).toHaveText('');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.context().close();
  });

  test('a short pull springs back without loading anything', async ({
    browser,
    baseURL,
  }) => {
    const { page, loadRequests } = await Phone.open({
      browser,
      baseURL: baseURL ?? '',
      standalone: true,
    });
    const before = loadRequests();

    await Phone.pull({ page, fromY: 300, distance: 40 });
    await page.waitForTimeout(500);

    expect(loadRequests()).toBe(before);
    await expect(page.getByRole('status')).toHaveText('');
    await page.context().close();
  });
});

test.describe('pull to refresh where it must stay out of the way', () => {
  test('a pull that starts in an open dialog does not refresh', async ({
    browser,
    baseURL,
  }) => {
    const { page, loadRequests } = await Phone.open({
      browser,
      baseURL: baseURL ?? '',
      standalone: true,
    });
    await page.getByRole('button', { name: /search/iu }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const before = loadRequests();

    await Phone.pull({ page, fromY: 300, distance: 140 });
    await page.waitForTimeout(500);

    expect(loadRequests()).toBe(before);
    await page.context().close();
  });

  test('outside the installed app the gesture is not installed', async ({
    browser,
    baseURL,
  }) => {
    const { page, loadRequests } = await Phone.open({
      browser,
      baseURL: baseURL ?? '',
      standalone: false,
    });
    const before = loadRequests();

    await Phone.pull({ page, fromY: 300, distance: 140 });
    await page.waitForTimeout(500);

    expect(loadRequests()).toBe(before);
    await expect(page.getByRole('status')).toHaveText('');
    await page.context().close();
  });
});
