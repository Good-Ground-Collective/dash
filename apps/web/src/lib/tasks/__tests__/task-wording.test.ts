import { describe, expect, it } from 'vitest';
import { TaskWording } from '#lib/tasks/task-wording.ts';

describe('TaskWording.failedLabel', () => {
  it.each([
    ['bench_lost', 'Failed: The bench stopped answering'],
    ['time_limit', 'Failed: Ran past its time limit'],
    ['silence_limit', 'Failed: The chat went quiet for too long'],
    ['bench_removed', 'Failed: The bench was removed'],
    ['no_clone', 'Failed: No clone of the repository on that bench'],
    ['credentials_unavailable', "Failed: Couldn't get its credentials"],
    ['credentials_revoked', 'Failed: Its credentials were revoked'],
    ['runner_error', 'Failed'],
    [null, 'Failed'],
  ])('%s reads %s', (code, label) => {
    expect(TaskWording.failedLabel(code)).toBe(label);
  });
});

describe('TaskWording.benchRefusal', () => {
  it('asks to pair again for a bench without the task permission', () => {
    expect(
      TaskWording.benchRefusal({ allowed: false, ready: false, reason: null }),
    ).toBe('Pair again to allow tasks');
  });

  it('says a colleague’s Personal bench is Personal', () => {
    expect(
      TaskWording.benchRefusal({
        allowed: false,
        ready: true,
        reason: null,
        refusalCode: 'TASK_BENCH_PERSONAL',
      }),
    ).toBe('Personal to the person who paired it');
  });

  it.each(['TASK_BENCH_NOT_PAIRED', 'SOMETHING_NEWER', null, undefined])(
    'asks to pair again for a refused bench with code %s',
    (refusalCode) => {
      expect(
        TaskWording.benchRefusal({
          allowed: false,
          ready: false,
          reason: null,
          refusalCode,
        }),
      ).toBe('Pair again to allow tasks');
    },
  );

  it('gives the bench’s own reason when it is allowed but not ready', () => {
    expect(
      TaskWording.benchRefusal({
        allowed: true,
        ready: false,
        reason: 'Node is missing',
      }),
    ).toBe('Cannot run tasks: Node is missing');
  });

  it('allows a bench that is allowed and ready', () => {
    expect(
      TaskWording.benchRefusal({ allowed: true, ready: true, reason: null }),
    ).toBeNull();
  });
});

describe('TaskWording.time', () => {
  it('words a time in UTC', () => {
    expect(TaskWording.time('2026-12-05T15:04:00.000Z')).toBe(
      'Dec 5, 2026, 3:04 PM UTC',
    );
  });
});
