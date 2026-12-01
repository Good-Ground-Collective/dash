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

  static async injectScroller(props: {
    page: Page;
    axis: 'horizontal' | 'vertical';
    scrollable: boolean;
  }): Promise<void> {
    await props.page.evaluate(
      ({ axis, scrollable }) => {
        const scroller = document.createElement('div');
        scroller.id = 'pull-fixture';
        scroller.style.cssText =
          'position:fixed;top:200px;left:0;width:100%;height:200px;z-index:1;background:#888;';
        const content = document.createElement('div');
        if (axis === 'horizontal') {
          scroller.style.overflowX = 'auto';
          content.style.cssText = `width:${scrollable ? 1000 : 100}px;height:50px;`;
        } else {
          scroller.style.overflowY = 'auto';
          content.style.cssText = `height:${scrollable ? 1000 : 100}px;`;
        }
        scroller.append(content);
        document.body.append(scroller);
        if (axis === 'vertical' && scrollable) scroller.scrollTop = 100;
      },
      { axis: props.axis, scrollable: props.scrollable },
    );
    const fixture = await props.page.evaluate(() => {
      const scroller = document.getElementById('pull-fixture');
      return {
        scrollsHorizontally:
          scroller !== null && scroller.scrollWidth > scroller.clientWidth,
        scrollTop: scroller?.scrollTop ?? 0,
      };
    });
    if (props.scrollable && props.axis === 'horizontal') {
      expect(fixture.scrollsHorizontally).toBe(true);
    } else if (props.scrollable) {
      expect(fixture.scrollTop).toBeGreaterThan(0);
    } else {
      expect(fixture.scrollsHorizontally).toBe(false);
      expect(fixture.scrollTop).toBe(0);
    }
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
    await page.getByRole('button', { name: /^Needs you/u }).click();
    await expect(page.getByRole('dialog', { name: 'Needs you' })).toBeVisible();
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
    await expect(page.getByRole('status')).toHaveCount(0);
    await page.context().close();
  });
});

test.describe('pull to refresh that starts inside a scroller', () => {
  for (const axis of ['horizontal', 'vertical'] as const) {
    test(`a pull that starts in a ${axis === 'horizontal' ? 'horizontally scrolling element' : 'scrolled inner container'} does not refresh`, async ({
      browser,
      baseURL,
    }) => {
      const { page, loadRequests } = await Phone.open({
        browser,
        baseURL: baseURL ?? '',
        standalone: true,
      });
      await Phone.injectScroller({ page, axis, scrollable: true });
      const before = loadRequests();

      await Phone.pull({ page, fromY: 250, distance: 140 });
      await page.waitForTimeout(500);

      expect(loadRequests()).toBe(before);
      await page.context().close();
    });

    test(`a pull that starts in a non-scrollable ${axis} element still refreshes`, async ({
      browser,
      baseURL,
    }) => {
      const { page, loadRequests } = await Phone.open({
        browser,
        baseURL: baseURL ?? '',
        standalone: true,
      });
      await Phone.injectScroller({ page, axis, scrollable: false });
      const before = loadRequests();

      await Phone.pull({ page, fromY: 250, distance: 140 });

      await expect.poll(loadRequests).toBeGreaterThan(before);
      await page.context().close();
    });
  }
});
