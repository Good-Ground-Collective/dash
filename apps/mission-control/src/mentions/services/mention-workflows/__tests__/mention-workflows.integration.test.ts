import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { DbosMentionsFixture } from '#src/mentions/__tests__/support/dbos-mentions-fixture.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new DbosMentionsFixture({
  databaseUrl: databaseUrl ?? 'postgres://unused@127.0.0.1/unused',
  name: 'dash_test_mention_workflows',
});

const first = '00000000-0000-4000-8000-0000000000d1';
const second = '00000000-0000-4000-8000-0000000000d2';

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch();
  }
});

beforeEach(() => {
  fixture.begin();
});

afterEach(() => {
  fixture.sync.release();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await fixture.stop();
});

describe.skipIf(databaseUrl === null)('Mention reads on DBOS', () => {
  it('enqueues one read for each connection that is due', async () => {
    fixture.sync.due = [first, second];

    await fixture.tick();
    await fixture.settle();

    expect(fixture.sync.read.toSorted()).toEqual([first, second]);
  }, 30_000);

  it('does not enqueue a connection again while its read is still queued or running', async () => {
    fixture.sync.due = [first];
    fixture.sync.hold();

    await fixture.tick();
    await fixture.tick();
    fixture.sync.release();
    await fixture.settle();

    expect(fixture.sync.read).toEqual([first]);
  }, 30_000);

  it('logs a read that failed without failing its workflow', async () => {
    const warn = vi.spyOn(DBOS.logger, 'warn');
    fixture.sync.due = [second];
    fixture.sync.outcome = { status: 'failed', error: 'Reading Jira failed.' };

    await fixture.tick();
    await fixture.settle();

    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      `Mention read of connection ${second} failed: Reading Jira failed.`,
    ]);
  }, 30_000);
});
