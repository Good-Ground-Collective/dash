import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { chatThreadId } from './support/tasks/stub-task-chat.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const importerThread = '20000000-0000-4000-8000-000000000001';
const archiveThread = '20000000-0000-4000-8000-000000000002';
const atticThread = '20000000-0000-4000-8000-000000000003';
const tokenWaitThread = '20000000-0000-4000-8000-000000000004';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The Tasks pages as the person sees them, and the stub's control over what Mission Control says. */
class Tasks {
  static research(): Locator {
    return page.getByRole('region', { name: 'Research', exact: true });
  }

  static followUp(): Locator {
    return page.getByRole('region', { name: 'Follow up', exact: true });
  }

  static task(question: string): Locator {
    return page.getByRole('article').filter({ hasText: question }).first();
  }

  static async ask(props: { question: string; bench?: string }): Promise<void> {
    const box = Tasks.research();
    await box.getByLabel('Question').fill(props.question);
    if (props.bench !== undefined) {
      await box.getByLabel('Bench').selectOption({ label: props.bench });
    }
    await box.getByRole('button', { name: 'Ask', exact: true }).click();
  }

  static async created(): Promise<number> {
    const response = await page.request.get(
      `${missionControl}/api/tasks/__stub/created`,
    );
    return z.object({ count: z.number() }).parse(await response.json()).count;
  }

  static async advanceLatest(state: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/tasks/__stub/advance-latest?state=${state}`,
    );
  }

  static async setDefaultBench(benchId: string | null): Promise<void> {
    const query = benchId === null ? '' : `?benchId=${benchId}`;
    await page.request.post(
      `${missionControl}/api/tasks/__stub/default-bench${query}`,
    );
  }

  static async openList(): Promise<void> {
    await page.goto('/tasks');
    await briefing.listening();
  }

  static async openThread(threadId: string): Promise<void> {
    await page.goto(`/tasks/${threadId}`);
    await briefing.listening();
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('Tasks is in the main navigation and opens the Tasks page', async () => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Tasks' })
    .click();

  await expect(page).toHaveURL(/\/tasks$/u);
  await expect(
    page.getByRole('heading', { name: 'Tasks', level: 1 }),
  ).toBeVisible();
});

test('the list shows open threads with their latest state, and Answered shows the answered ones', async () => {
  await Tasks.openList();

  const threads = page.getByRole('list', { name: 'Research threads' });
  await expect(threads.getByRole('listitem')).toHaveCount(3);
  await expect(threads.getByRole('listitem').first()).toContainText(
    'Which queue should the importer use?',
  );
  await expect(threads.getByRole('listitem').first()).toContainText(
    'Waiting on you',
  );
  await expect(threads.getByRole('listitem').nth(1)).toContainText(
    'Waiting for Attic',
  );
  await expect(threads).not.toContainText('How are the archives stored?');

  await page.getByRole('link', { name: 'Answered' }).click();
  await expect(page).toHaveURL(/status=answered/u);
  await expect(threads).toContainText('How are the archives stored?');
  await expect(threads).not.toContainText('importer');
});

test('a queued task with no usable Claude token says it waits for one, on the list and its thread, and can be cancelled', async () => {
  await Tasks.openList();
  const row = page
    .getByRole('list', { name: 'Research threads' })
    .getByRole('listitem')
    .filter({ hasText: 'nightly report' });
  await expect(row).toContainText('Waiting for a Claude token');

  await Tasks.openThread(tokenWaitThread);
  const task = Tasks.task('nightly report');
  const state = task.locator('[data-part="task-state"]');
  await expect(state).toHaveText('Waiting for a Claude token');
  await task.getByRole('button', { name: 'Cancel' }).click();

  await expect(state).toHaveText('Cancelled');
});

test('a queued chat with no usable Claude token says it waits for one on its thread, and can be cancelled', async () => {
  const chat = Tasks.task('Why is the importer slow?');
  const start = async (query: string) => {
    await page.request.post(
      `${missionControl}/api/tasks/__stub/chat/start?state=queued${query}`,
    );
    await Tasks.openThread(chatThreadId);
  };

  const state = chat.locator('[data-part="task-state"]');
  await start('');
  await expect(state).toHaveText('Queued');

  await start('&waitingFor=claude_token');
  await expect(state).toHaveText('Waiting for a Claude token');
  await chat.getByRole('button', { name: 'Cancel' }).click();

  await expect(state).toHaveText('Cancelled');
});

test('an empty or over-long question shows an error and posts nothing', async () => {
  await Tasks.openList();

  await Tasks.ask({ question: '   ' });
  await expect(Tasks.research().getByRole('alert')).toContainText('4,000');

  await Tasks.ask({ question: 'x'.repeat(4001) });
  await expect(Tasks.research().getByRole('alert')).toContainText('4,000');

  expect(await Tasks.created()).toBe(0);
  await expect(page).toHaveURL(/\/tasks$/u);
});

test('asking posts the question and opens the new thread, queued', async () => {
  await Tasks.openList();

  await Tasks.ask({ question: 'Which database fits the audit log?' });

  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/u);
  await expect(
    page.getByRole('heading', {
      name: 'Which database fits the audit log?',
      level: 1,
    }),
  ).toBeVisible();
  await expect(Tasks.task('Which database fits the audit log?')).toContainText(
    'Queued',
  );
  expect(await Tasks.created()).toBe(1);
});

test('a bench that cannot run tasks cannot be chosen, and says why', async () => {
  await Tasks.openList();
  const bench = Tasks.research().getByLabel('Bench');

  await expect(
    bench.getByRole('option', { name: 'Studio Mac', exact: true }),
  ).toBeEnabled();
  await expect(
    bench.getByRole('option', { name: /Old Linux/u }),
  ).toBeDisabled();
  await expect(bench.getByRole('option', { name: /Old Linux/u })).toHaveText(
    /Pair again to allow tasks/u,
  );
  await expect(bench.getByRole('option', { name: /Desk/u })).toBeDisabled();
  await expect(bench.getByRole('option', { name: /Desk/u })).toHaveText(
    /Cannot run tasks: Node is missing/u,
  );
  await expect(bench).toHaveValue(/^30000000-0000-4000-8000-000000000001$/u);
});

test('with no default bench and none chosen the box says to choose one', async () => {
  await Tasks.setDefaultBench(null);
  await Tasks.openList();

  await Tasks.ask({ question: 'Which database fits the audit log?' });

  await expect(Tasks.research().getByRole('alert')).toContainText(
    'Choose a bench',
  );
  expect(await Tasks.created()).toBe(0);

  await Tasks.ask({
    question: 'Which database fits the audit log?',
    bench: 'Studio Mac',
  });
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/u);
});

test('the thread page words each task’s state and links where it leads', async () => {
  await Tasks.openThread(importerThread);

  const done = Tasks.task('Which queue should the importer use?');
  await expect(done).toContainText('Done');
  await expect(done).toContainText('$0.42');
  await expect(
    done.getByRole('link', { name: 'Open the answer' }),
  ).toHaveAttribute('href', '/artifacts/artifact-importer-queue');
  const waiting = Tasks.task('And what does it cost to run?');
  await expect(waiting).toContainText('Waiting on you');
  await expect(waiting.getByRole('link')).toHaveAttribute(
    'href',
    '/questions/permission-question-1',
  );

  await Tasks.openThread(archiveThread);
  await expect(Tasks.task('How are the archives stored?')).toContainText(
    'Answer being prepared',
  );

  await Tasks.openThread(atticThread);
  await expect(Tasks.task('attic bench')).toContainText('Waiting for Attic');
});

test('a task whose credentials were revoked says so on the list and its thread', async () => {
  const label = 'Failed: Its credentials were revoked';
  await Tasks.openThread(atticThread);
  await Tasks.advanceLatest('failed&failureReason=credentials_revoked');
  await expect(
    Tasks.task('attic bench').locator('[data-part="task-state"]'),
  ).toHaveText(label);

  await Tasks.openList();
  await expect(
    page
      .getByRole('list', { name: 'Research threads' })
      .getByRole('listitem')
      .filter({ hasText: 'attic bench' }),
  ).toContainText(label);
});

test('a chat whose credentials were revoked says so on its thread', async () => {
  await page.request.post(
    `${missionControl}/api/tasks/__stub/chat/start?state=failed&failureReason=credentials_revoked`,
  );
  await Tasks.openThread(chatThreadId);

  await expect(
    Tasks.task('Why is the importer slow?').locator('[data-part="task-state"]'),
  ).toHaveText('Failed: Its credentials were revoked');
});

test('following up adds a task, cancelling ends it, and retrying queues it again', async () => {
  await Tasks.openThread(importerThread);

  await Tasks.followUp()
    .getByLabel('Question')
    .fill('Does it need a second worker?');
  await Tasks.followUp().getByRole('button', { name: 'Follow up' }).click();

  const followUp = Tasks.task('Does it need a second worker?');
  await expect(followUp).toContainText('Queued');
  await expect(Tasks.followUp().getByLabel('Question')).toHaveValue('');

  await followUp.getByRole('button', { name: 'Cancel' }).click();
  await expect(followUp).toContainText('Cancelled');
  await expect(followUp.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await expect(followUp.getByRole('alert')).toHaveCount(0);

  await followUp.getByRole('button', { name: 'Retry' }).click();
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: 'Does it need a second worker?' }),
  ).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a cancel that Mission Control refuses says why on that task', async () => {
  await Tasks.openThread(atticThread);
  const task = Tasks.task('attic bench');
  await page.route(
    /\?(%2F|\/)cancel/u,
    async (route) => {
      await Tasks.advanceLatest('done');
      await route.continue();
    },
    { times: 1 },
  );

  await task.getByRole('button', { name: 'Cancel' }).click();

  await expect(task.getByRole('alert')).toContainText('already ended');
});

test('marking answered closes the thread, and a follow-up reopens it', async () => {
  await Tasks.openThread(importerThread);

  await page.getByRole('button', { name: 'Mark answered' }).click();
  await expect(page.locator('[data-part="thread-status"]')).toHaveText(
    'Answered',
  );
  await expect(page.getByRole('button', { name: 'Mark answered' })).toHaveCount(
    0,
  );

  await Tasks.followUp().getByLabel('Question').fill('One more thing?');
  await Tasks.followUp().getByRole('button', { name: 'Follow up' }).click();
  await expect(page.locator('[data-part="thread-status"]')).toHaveText('Open');
});

test('a task that Mission Control moves refreshes the open thread and the list without a reload', async () => {
  await Tasks.openThread(atticThread);
  const task = Tasks.task('attic bench');
  await expect(task).toContainText('Waiting for Attic');
  await expect(task.getByRole('button', { name: 'Cancel' })).toBeVisible();

  await Tasks.advanceLatest('running');
  await expect(task).toContainText('Running');

  await Tasks.advanceLatest('failed');
  await expect(task).toContainText('Failed');
  await expect(task.getByRole('button', { name: 'Retry' })).toBeVisible();

  await Tasks.openList();
  const row = page
    .getByRole('list', { name: 'Research threads' })
    .getByRole('listitem')
    .filter({ hasText: 'attic bench' });
  await expect(row).toContainText('Failed');

  await Tasks.advanceLatest('cancelled');
  await expect(row).toContainText('Cancelled');
});
