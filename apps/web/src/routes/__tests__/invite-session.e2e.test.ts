import { expect, test } from '@playwright/test';
import { InviteVisit } from '#support/workspaces/invite-visit.ts';

const newPerson = { name: 'Grace Hopper', email: 'grace@example.com' };
const sessionRead = '**/api/auth/get-session';

let visit: InviteVisit;

test.beforeEach(async ({ page }, testInfo) => {
  visit = new InviteVisit({ page, metadata: testInfo.project.metadata });
  await visit.prepare();
});

test('registering waits until it can be told who is signed in', async ({
  page,
}) => {
  await page.goto('/invite#stub-invite-open');
  await visit.fillDetails(newPerson);
  await page.route(sessionRead, (route) => route.abort());
  await visit.register();

  await expect(page.getByRole('alert')).toHaveText(
    'Couldn’t check who is signed in',
  );
  await expect(page.getByLabel('Display name')).toHaveValue(newPerson.name);
  await expect(page.getByLabel('Email')).toHaveValue(newPerson.email);
  expect(visit.asked('/invites/begin')).toBe(false);

  await page.unroute(sessionRead);
  await visit.register();
  await expect(page).toHaveURL('/setup/recovery-codes?invited');
});
