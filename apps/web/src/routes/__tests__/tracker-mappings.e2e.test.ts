import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { githubMappingId } from './support/objectives/tracker-mappings/stub-mappings.ts';
import { TrackerMappingPage } from './support/settings/tracker-mapping-page.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const mobile = { width: 390, height: 844 };

test.describe.configure({ mode: 'serial' });

let page: Page;
let mapping: TrackerMappingPage;
let missionControl = '';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  page = await browser.newPage({ baseURL: baseURL ?? '' });
  mapping = new TrackerMappingPage({ page });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/objectives/__stub/scenario?name=with-jira`,
  );
});

test('the GitHub page lists each organization with its unmapped count and opens its mapping', async () => {
  await page.goto('/settings/integrations/github');

  await expect(mapping.listed()).toHaveCount(1);
  await expect(mapping.listed()).toContainText('5 unmapped');
  await expect(mapping.listed()).toContainText('acme-labs');
  await expect(mapping.listed()).toContainText('3 Projects · 1 repository');
  await mapping.listed().getByRole('link').click();

  await expect(page).toHaveURL('/settings/integrations/github/acme-labs');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('acme-labs');
  await expect(mapping.tab('Statuses')).toHaveAttribute(
    'href',
    '?tab=statuses',
  );
  await expect(mapping.tab('Priority')).toBeDisabled();
  await expect(mapping.tab('Due date')).toBeDisabled();
  await expect(page.getByRole('row')).toHaveCount(7);
});

test('a placed value leaves every other picker', async () => {
  await mapping.place('Review', 'status:in-review');

  await expect(mapping.values('Review')).toHaveText(['status:in-review']);
  await expect(mapping.statuses()).toContainText('4 unmapped');
  await mapping.add('Done').click();
  await expect(mapping.option('status:verification')).toContainText('1 ticket');
  await expect(mapping.option('status:in-review')).toHaveCount(0);
  await expect(mapping.option('In Review')).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('removing a chip frees the value', async () => {
  await mapping.remove('Review', 'status:in-review').click();

  await expect(mapping.values('Review')).toHaveCount(0);
  await mapping.add('Done').click();
  await expect(mapping.option('status:in-review')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('changing a row’s source clears its values only once confirmed', async () => {
  const source = mapping.source('Doing');
  const dialog = page.getByRole('alertdialog');

  await source.selectOption('project_status');
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(source).toHaveValue('label');
  await expect(mapping.values('Doing')).toHaveText(['status:in-progress']);

  await source.selectOption('project_status');
  await dialog.getByRole('button', { name: 'Change source' }).click();

  await expect(mapping.values('Doing')).toHaveCount(0);
  await expect(source).toHaveValue('project_status');
  await mapping.add('Doing').click();
  await expect(mapping.option('In Progress')).toContainText('4 tickets');
  await expect(mapping.option('status:in-progress')).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('a value someone else placed first refreshes the mapping', async () => {
  await mapping.add('Review').click();
  await page.request.post(
    `${missionControl}/objectives/__stub/claim-value?id=${githubMappingId}&stage=done&source=label&value=status:verification`,
  );

  await mapping.option('status:verification').click();

  await expect(page.getByRole('alert')).toHaveText(
    'That value is already mapped to another stage.',
  );
  await expect(mapping.values('Done')).toHaveText(['status:verification']);
  await expect(mapping.values('Review')).toHaveCount(0);
});

test('a change made elsewhere arrives without a reload', async () => {
  await page.request.post(
    `${missionControl}/objectives/__stub/claim-value?id=${githubMappingId}&stage=wont_do&source=label&value=status:in-review&publish=true`,
  );

  await expect(mapping.values('Won’t do')).toHaveText(['status:in-review']);
});

test('a Jira space’s mapping has no source column', async () => {
  await page.goto('/settings/integrations/jira');
  const spaces = page.getByRole('list', { name: 'Jira mappings' });
  await expect(spaces).toContainText('acme.atlassian.net');
  await spaces.getByRole('link', { name: /NBND/u }).click();

  await expect(page).toHaveURL(
    '/settings/integrations/jira/acme.atlassian.net/NBND',
  );
  await expect(page.getByRole('columnheader')).toHaveText([
    'Dash stage',
    'Jira statuses',
  ]);
  await expect(page.getByRole('combobox', { name: /source/u })).toHaveCount(0);
  await mapping.place('Review', 'Code Review');
  await expect(mapping.values('Review')).toHaveText(['Code Review']);
});

test('on a phone the rows stack and the picker opens as a sheet', async () => {
  await page.setViewportSize(mobile);
  await page.goto('/settings/integrations/github/acme-labs');

  const stage = await page.getByRole('rowheader').first().boundingBox();
  const source = await mapping.source('To do').boundingBox();
  expect(source?.y).toBeGreaterThan(stage?.y ?? 0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
  ).toBe(false);

  await mapping.add('Verification').click();
  const sheet = page.getByRole('dialog', {
    name: 'Add a value to Verification',
  });
  const box = await sheet.boundingBox();
  expect(box?.width).toBe(mobile.width);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(mobile.height);
});
