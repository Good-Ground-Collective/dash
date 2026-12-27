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
  await expect(mapping.tab('Priority')).toHaveAttribute(
    'href',
    '?tab=priority',
  );
  await expect(mapping.tab('Due date')).toHaveAttribute(
    'href',
    '?tab=due-date',
  );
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
  await expect(spaces).toContainText('NBND');
  await expect(spaces).toContainText('Northbound · acme.atlassian.net');
  await spaces.getByRole('link', { name: /NBND/u }).click();

  await expect(page).toHaveURL(
    '/settings/integrations/jira/acme.atlassian.net/NBND',
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NBND');
  await expect(
    page.getByText('Northbound · acme.atlassian.net', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('columnheader')).toHaveText([
    'Dash stage',
    'Jira statuses',
  ]);
  await expect(page.getByRole('combobox', { name: /source/u })).toHaveCount(0);
  await mapping.place('Review', 'Code Review');
  await expect(mapping.values('Review')).toHaveText(['Code Review']);
});

test('labels show a fixed rule until a priority field is chosen', async () => {
  await page.goto('/settings/integrations/github/acme-labs');
  await mapping.tab('Priority').click();
  await expect(mapping.field('GitHub')).toHaveValue('');
  await expect(mapping.field('GitHub').getByRole('option')).toHaveText([
    'Labels',
    'Severity',
    'Impact',
  ]);
  for (const priority of ['P1', 'P2', 'P3']) {
    await expect(mapping.values(priority)).toHaveText([priority]);
  }
  await expect(mapping.editors()).toHaveCount(0);
  await expect(mapping.priority()).not.toContainText('unmapped');

  await mapping.field('GitHub').selectOption('Severity');

  await expect(mapping.priority()).toContainText('3 unmapped');
  await expect(mapping.editors()).toHaveCount(3);
  await expect(mapping.values('P1')).toHaveCount(0);
  await expect(page.getByRole('rowheader')).toHaveText(['P1', 'P2', 'P3']);
});

test('a value placed in a priority row leaves every other picker', async () => {
  await mapping.place('P1', 'Sev 1');

  await expect(mapping.values('P1')).toHaveText(['Sev 1']);
  await expect(mapping.priority()).toContainText('2 unmapped');
  await mapping.add('P2').click();
  await expect(mapping.option('Sev 2')).toBeVisible();
  await expect(mapping.option('Sev 1')).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('changing the priority field clears the rows only once confirmed', async () => {
  const field = mapping.field('GitHub');
  const dialog = page.getByRole('alertdialog');

  await field.selectOption('Impact');
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(field).toHaveValue('Severity');
  await expect(mapping.values('P1')).toHaveText(['Sev 1']);

  await field.selectOption('Impact');
  await dialog.getByRole('button', { name: 'Change field' }).click();

  await expect(field).toHaveValue('Impact');
  await expect(mapping.values('P1')).toHaveCount(0);
});

test('the due date field is chosen and turned off', async () => {
  await mapping.tab('Due date').click();
  const field = mapping.field('GitHub');
  await expect(field.getByRole('option')).toHaveText(['None', 'Ship date']);
  await expect(field).toBeEnabled();

  await field.selectOption('Ship date');
  await page.reload();
  await expect(field).toHaveValue('Ship date');

  await expect(field).toBeEnabled();
  await field.selectOption('');
  await page.reload();
  await expect(field).toHaveValue('');
});

test('fields that cannot be listed say why', async () => {
  await page.request.post(
    `${missionControl}/objectives/__stub/fail-fields?id=${githubMappingId}`,
  );
  await page.reload();

  await expect(page.locator('[data-part="field-select-error"]')).toHaveText(
    'GitHub’s fields could not be listed.',
  );
});

test('a Jira space starts from Jira’s own Priority and Due date', async () => {
  await page.goto(
    '/settings/integrations/jira/acme.atlassian.net/NBND?tab=priority',
  );
  await expect(mapping.field('Jira')).toHaveValue('priority');
  await mapping.place('P1', 'Highest');
  await expect(mapping.values('P1')).toHaveText(['Highest']);

  await mapping.tab('Due date').click();
  await expect(mapping.field('Jira').getByRole('option')).toHaveText([
    'None',
    'Due date',
    'Ship date',
  ]);
  await expect(mapping.field('Jira')).toHaveValue('duedate');
});

test('on a phone the priority rows stack and pick from a sheet', async () => {
  await page.setViewportSize(mobile);
  await page.goto(
    '/settings/integrations/jira/acme.atlassian.net/NBND?tab=priority',
  );

  const name = await page.getByRole('rowheader').first().boundingBox();
  const add = await mapping.add('P1').boundingBox();
  expect(add?.y).toBeGreaterThan(name?.y ?? 0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
  ).toBe(false);

  await expect(mapping.add('P2')).toBeEnabled();
  await mapping.add('P2').click();
  await expect(
    page.getByRole('dialog', { name: 'Add a value to P2' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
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
