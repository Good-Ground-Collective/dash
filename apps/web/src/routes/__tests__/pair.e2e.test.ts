import { expect, type Locator, type Page, test } from '@playwright/test';
import type { z } from 'zod';

import {
  codeRequestWireSchema,
  issuedCodeSchema,
  keyRequestWireSchema,
  pairedSchema,
  projectSettingsSchema,
  recordedSchema,
  refusalSchema,
} from './support/bench-pairing/pair-wire.ts';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** A bench's daemon, as far as pairing goes: it asks for a code, and collects its key from Mission Control, never through the page. */
class Daemon {
  readonly deviceCode: string;
  readonly userCode: string;

  private constructor(props: { deviceCode: string; userCode: string }) {
    this.deviceCode = props.deviceCode;
    this.userCode = props.userCode;
  }

  /** The code as the bench prints it, such as `KXQF-7HPM`. */
  get shownCode(): string {
    return `${this.userCode.slice(0, 4)}-${this.userCode.slice(4)}`;
  }

  async collectKey(): Promise<z.infer<typeof pairedSchema>> {
    const response = await page.request.post(
      `${missionControl}/api/auth/bench-pairing/key`,
      {
        data: keyRequestWireSchema.parse({
          grantType: 'urn:ietf:params:oauth:grant-type:device_code',
          deviceCode: this.deviceCode,
          clientId: 'dash-bench-daemon',
        }),
      },
    );
    return pairedSchema.parse(await response.json());
  }

  async refusal(): Promise<string> {
    const response = await page.request.post(
      `${missionControl}/api/auth/bench-pairing/key`,
      { data: keyRequestWireSchema.parse({ deviceCode: this.deviceCode }) },
    );
    return refusalSchema.parse(await response.json()).error;
  }

  static async ask(): Promise<Daemon> {
    const response = await page.request.post(
      `${missionControl}/api/auth/device/code`,
      { data: codeRequestWireSchema.parse({ clientId: 'dash-bench-daemon' }) },
    );
    const issued = issuedCodeSchema.parse(await response.json());
    return new Daemon({
      deviceCode: issued.deviceCode,
      userCode: issued.userCode,
    });
  }
}

class PairPage {
  static async enterCode(code: string): Promise<void> {
    await page.goto('/pair');
    await page.getByLabel('Code', { exact: true }).fill(code);
    await page.getByRole('button', { name: 'Continue' }).click();
  }

  static harnessUpdates(): Locator {
    return page.getByLabel(
      'Let Dash update harnesses, the bench daemon and Claude Code plugins on this bench',
    );
  }

  static async approveAs(benchId: string): Promise<void> {
    await page.getByLabel('Bench ID').fill(benchId);
    await page.getByRole('button', { name: 'Approve' }).click();
  }

  /** What Mission Control has recorded for the code, as the bench would see it from the other side. */
  static async recorded(
    userCode: string,
  ): Promise<z.infer<typeof recordedSchema>['requests'][number] | undefined> {
    const response = await page.request.get(
      `${missionControl}/api/auth/__stub/bench-pairings`,
    );
    return recordedSchema
      .parse(await response.json())
      .requests.find((request) => request.userCode === userCode);
  }

  static async expectFitsPhone(): Promise<void> {
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }

  static async expectTapTargets(targets: Locator[]): Promise<void> {
    for (const target of targets) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  missionControl = missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.request.post(`${missionControlUrl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControlUrl}/api/auth/__stub/sign-in`);
  await page.goto('/settings/passkeys');
  await page.getByLabel('Add a passkey').fill('Desk');
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(
    page.getByRole('list', { name: 'Your passkeys' }).getByText('Desk'),
  ).toBeVisible();
});

test('a bench is approved by typing its code, and its key never reaches the page', async () => {
  const daemon = await Daemon.ask();
  expect(await daemon.refusal()).toBe('authorization_pending');

  await PairPage.enterCode(daemon.shownCode.toLowerCase());
  await expect(page.getByText(daemon.shownCode)).toBeVisible();
  await expect(PairPage.harnessUpdates()).not.toBeChecked();
  await PairPage.approveAs('mac-studio');

  await expect(
    page.getByRole('heading', { name: 'Bench approved' }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText(
    'Approved as bench mac-studio',
  );
  const paired = await daemon.collectKey();
  expect(paired).toMatchObject({
    benchId: 'mac-studio',
    scopes: ['heartbeat:write', 'telemetry:write'],
  });
  expect(paired.apiKey).toMatch(/^dash_dev_/u);
  expect(await page.content()).not.toContain(paired.apiKey);
});

test('the harness update choice is separate, and reaches the key only when ticked', async () => {
  const daemon = await Daemon.ask();

  await PairPage.enterCode(daemon.shownCode);
  await PairPage.harnessUpdates().check();
  await PairPage.approveAs('linux-box');

  await expect(
    page.getByRole('heading', { name: 'Bench approved' }),
  ).toBeVisible();
  expect(await PairPage.recorded(daemon.userCode)).toMatchObject({
    benchId: 'linux-box',
    harnessUpdate: true,
  });
  const paired = await daemon.collectKey();
  expect(paired.scopes).toEqual([
    'heartbeat:write',
    'telemetry:write',
    'bench:harness-update',
  ]);
});

test('the code can come in the link the bench shows', async () => {
  const daemon = await Daemon.ask();

  await page.goto(`/pair?user_code=${daemon.userCode}`);

  await expect(page.getByLabel('Code', { exact: true })).toHaveValue(
    daemon.userCode,
  );
  expect(await PairPage.recorded(daemon.userCode)).toMatchObject({
    status: 'pending',
    benchId: null,
  });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(daemon.shownCode)).toBeVisible();
  await expect(page.getByLabel('Bench ID')).toBeVisible();
  expect(await PairPage.recorded(daemon.userCode)).toMatchObject({
    status: 'pending',
  });
});

test('a link carrying a code nobody asked for shows the refusal and approves nothing', async () => {
  await page.goto('/pair?user_code=AAAAAAAA');
  await expect(page.getByLabel('Code', { exact: true })).toHaveValue(
    'AAAAAAAA',
  );
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('alert')).toContainText('No bench is waiting');
  await expect(page.getByLabel('Bench ID')).toHaveCount(0);
});

test('a link carrying a malformed code shows an error and approves nothing', async () => {
  await page.goto('/pair?user_code=KX');
  await expect(page.getByLabel('Code', { exact: true })).toHaveValue('KX');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('alert')).toContainText('Enter the 8 characters');
  await expect(page.getByLabel('Bench ID')).toHaveCount(0);
});

test('a code nobody asked for is refused with a reason', async () => {
  await PairPage.enterCode('AAAA-AAAA');

  await expect(page.getByRole('alert')).toContainText('No bench is waiting');
  await expect(page.getByLabel('Code', { exact: true })).toBeVisible();
});

test('an unfinished code is refused before Mission Control is asked', async () => {
  await PairPage.enterCode('KXQF');

  await expect(page.getByRole('alert')).toContainText('Enter the 8 characters');
});

test('denying a code leaves the bench without a key', async () => {
  const daemon = await Daemon.ask();

  await PairPage.enterCode(daemon.shownCode);
  await page.getByRole('button', { name: 'Deny' }).click();

  await expect(
    page.getByRole('heading', { name: 'Bench denied' }),
  ).toBeVisible();
  expect(await daemon.refusal()).toBe('access_denied');
});

test('a bench that is already paired warns that approving replaces its key', async () => {
  await page.request.post(
    `${missionControl}/api/auth/service-accounts/create`,
    {
      data: {
        kind: 'bench',
        name: 'Studio Mac',
        benchId: 'studio-mac',
        description: 'The desk machine',
        scopes: ['heartbeat:write'],
      },
    },
  );
  const daemon = await Daemon.ask();

  await PairPage.enterCode(daemon.shownCode);
  await page.getByLabel('Bench ID').fill('studio-mac');

  await expect(page.getByRole('status')).toContainText(
    '“studio-mac” is already paired. Approving replaces its key',
  );
});

test('a stale session asks for the passkey, then approves', async () => {
  const daemon = await Daemon.ask();
  await page.request.post(`${missionControl}/api/auth/__stub/age-session`);

  await PairPage.enterCode(daemon.shownCode);
  await PairPage.harnessUpdates().check();
  await PairPage.approveAs('stale-box');

  await expect(page.getByRole('alert')).toContainText(
    'Approving a bench needs a sign-in from the last 15 minutes',
  );
  expect(await PairPage.recorded(daemon.userCode)).toMatchObject({
    benchId: null,
    status: 'pending',
  });
  await page.getByRole('button', { name: 'Confirm with a passkey' }).click();

  await expect(
    page.getByRole('heading', { name: 'Bench approved' }),
  ).toBeVisible();
  const paired = await daemon.collectKey();
  expect(paired).toMatchObject({ benchId: 'stale-box' });
  expect(paired.scopes).toContain('bench:harness-update');
});

test('at 390 px the pairing steps fit without sideways scrolling and have 44 px tap targets', async () => {
  const daemon = await Daemon.ask();
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/pair');
  await PairPage.expectFitsPhone();
  await PairPage.expectTapTargets([
    page.getByLabel('Code', { exact: true }),
    page.getByRole('button', { name: 'Continue' }),
  ]);

  await page.getByLabel('Code', { exact: true }).fill(daemon.shownCode);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page
    .getByLabel('Bench ID')
    .fill('a-rather-long-bench-identifier-for-a-phone');
  await PairPage.expectFitsPhone();
  await PairPage.expectTapTargets([
    page.getByLabel('Bench ID'),
    page.locator('label.harness'),
    page.getByRole('button', { name: 'Approve' }),
    page.getByRole('button', { name: 'Deny' }),
  ]);
});

test('a signed-out visitor is sent to sign in', async () => {
  await page.context().clearCookies();

  await page.goto('/pair');

  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fpair$/u);
});

test('signing in from a link with a code lands back on /pair with the code filled in', async () => {
  const daemon = await Daemon.ask();
  await page.context().clearCookies();

  const hop = page.waitForURL(/sign-in\?returnTo=/u, { waitUntil: 'commit' });
  await Promise.all([hop, page.goto(`/pair?user_code=${daemon.userCode}`)]);

  await expect(page).toHaveURL(`/pair?user_code=${daemon.userCode}`);
  await expect(page.getByLabel('Code', { exact: true })).toHaveValue(
    daemon.userCode,
  );
});
