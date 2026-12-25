import { expect, test } from '@playwright/test';
import { InviteVisit } from '#support/workspaces/invite-visit.ts';

const newPerson = { name: 'Grace Hopper', email: 'grace@example.com' };

let visit: InviteVisit;
let verify: (verified: boolean) => Promise<void>;

test.beforeEach(async ({ page }, testInfo) => {
  visit = new InviteVisit({ page, metadata: testInfo.project.metadata });
  verify = await visit.prepare();
});

test('the token leaves the address bar and is kept nowhere', async ({
  page,
}) => {
  await page.goto('/invite#stub-invite-open');

  await visit.expectTitle('Join ThinkLP Staging');
  await page.waitForLoadState('networkidle');
  await visit.expectForgotten('stub-invite-open');
});

test('a new person registers a passkey and lands in the workspace without Connect GitHub', async ({
  page,
}) => {
  await page.goto('/invite#stub-invite-open');
  await visit.fillDetails(newPerson);
  await visit.register();

  await expect(page).toHaveURL('/setup/recovery-codes?invited');
  await visit.expectTitle('Save your recovery codes');
  await expect(page.getByText(/Step \d of 4/u)).toHaveCount(0);
  await visit.saveRecoveryCodes();

  await expect(page).toHaveURL('/');
  await expect(page.locator('.workspace-trigger')).toContainText(
    'ThinkLP Staging',
  );
});

test('a cancelled passkey prompt keeps what was typed and the next try works', async ({
  page,
}) => {
  await verify(false);
  await page.goto('/invite#stub-invite-open');
  await visit.fillDetails(newPerson);
  await visit.register();

  await expect(page.getByRole('alert')).toContainText('passkey prompt');
  await expect(page.getByLabel('Display name')).toHaveValue(newPerson.name);

  await verify(true);
  await visit.register();
  await expect(page).toHaveURL('/setup/recovery-codes?invited');
});

test('a taken email signs in on the page, then joins', async ({ page }) => {
  await visit.signInDirectly();
  await page.goto('/settings/security');
  await page.getByLabel('Add a passkey').fill('Desk');
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(page.getByRole('button', { name: 'Rename Desk' })).toBeVisible();
  await page.context().clearCookies({ name: 'better-auth.session_token' });

  await page.goto('/invite#stub-invite-open');
  await visit.fillDetails({ name: 'Ada', email: 'ada@example.com' });
  await visit.register();
  await expect(page.getByRole('alert')).toHaveText(
    'That email already has an account',
  );
  await expect(page.getByLabel('Email')).toHaveAttribute(
    'aria-invalid',
    'true',
  );

  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Signed in as ada@example.com')).toBeVisible();
  await visit.expectForgotten('stub-invite-open');
  await page.getByRole('button', { name: 'Join' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.locator('.workspace-trigger')).toContainText(
    'ThinkLP Staging',
  );
});

test('a signed-in person joins and lands in that workspace', async ({
  page,
}) => {
  await visit.signInDirectly();
  await page.goto('/invite#stub-invite-open');

  await visit.expectTitle('ThinkLP Staging');
  await expect(page.getByText('Member', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Join' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.locator('.workspace-trigger')).toContainText(
    'ThinkLP Staging',
  );
});

test('a join that didn’t switch is followed by a switch', async ({ page }) => {
  await visit.signInDirectly();
  await page.goto('/invite#stub-invite-unswitched');
  await page.getByRole('button', { name: 'Join' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.locator('.workspace-trigger')).toContainText(
    'ThinkLP Staging',
  );
});

test('someone already a member just lands in the workspace', async ({
  page,
}) => {
  await visit.signInDirectly();
  await visit.scenario('two-workspaces');
  await page.goto('/invite#stub-invite-open');
  await page.getByRole('button', { name: 'Join' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.locator('.workspace-trigger')).toContainText(
    'ThinkLP Staging',
  );
});

test('someone signed in as another person signs out and keeps the invite', async ({
  page,
}) => {
  await visit.signInDirectly();
  await page.goto('/invite#stub-invite-open');
  await page.getByRole('button', { name: 'Sign out' }).click();

  await visit.expectTitle('Join ThinkLP Staging');
  await visit.fillDetails(newPerson);
  await visit.register();
  await expect(page).toHaveURL('/setup/recovery-codes?invited');
});

test('the same link in a second tab has been used', async ({
  page,
  context,
}) => {
  await visit.signInDirectly();
  await page.goto('/invite#stub-invite-open');
  const second = await context.newPage();
  await second.goto('/invite#stub-invite-open');
  await expect(second.getByRole('button', { name: 'Join' })).toBeVisible();

  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page).toHaveURL('/');
  await second.getByRole('button', { name: 'Join' }).click();

  await expect(
    second.getByRole('heading', { name: 'This invite has been used' }),
  ).toBeFocused();
  await expect(
    second.getByRole('region').getByRole('link', { name: 'Home' }),
  ).toBeVisible();
});

for (const [token, title] of [
  ['stub-invite-expired', 'This invite has expired'],
  ['stub-invite-used', 'This invite has been used'],
  ['stub-invite-revoked', 'This invite was revoked'],
  ['stub-invite-nobody-made', 'This invite link doesn’t work'],
  ['', 'This invite link doesn’t work'],
] as const) {
  test(`/invite#${token} shows its own state`, async ({ page }) => {
    await page.goto(`/invite#${token}`);

    await visit.expectTitle(title);
    await expect(page.getByRole('main').getByRole('link')).toHaveText([
      'Sign in',
    ]);
  });
}

test('an unreachable check can be tried again', async ({ page }) => {
  await page.goto('/invite#stub-invite-unavailable');
  await visit.expectTitle('Can’t check this invite');
  await page.getByRole('button', { name: 'Try again' }).click();

  await visit.expectTitle('Join ThinkLP Staging');
});

test('another link opened in the same tab replaces the one on offer, and leaves no token', async ({
  page,
}) => {
  await page.goto('/invite#stub-invite-open');
  await visit.expectTitle('Join ThinkLP Staging');

  await page.goto('/invite#stub-invite-revoked');

  await visit.expectTitle('This invite was revoked');
  await page.waitForLoadState('networkidle');
  await visit.expectForgotten('stub-invite-revoked');
});
