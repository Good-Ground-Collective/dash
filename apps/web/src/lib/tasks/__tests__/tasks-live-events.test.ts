import { describe, expect, it } from 'vitest';
import { TasksLiveEvents } from '#lib/tasks/tasks-live-events.ts';

const threadId = '20000000-0000-4000-8000-000000000001';

/** A `task.thread-updated` payload. */
class ThreadUpdates {
  static for(objectiveId: string | null) {
    return { threadId, status: 'open', objectiveId };
  }
}

describe('TasksLiveEvents.threadUpdatedFor', () => {
  it('keeps the event name and accepts a change to a thread linked to the objective', () => {
    const event = TasksLiveEvents.threadUpdatedFor(() => 'E_passkeys');

    expect(event.name).toBe('task.thread-updated');
    expect(
      event.schema.safeParse(ThreadUpdates.for('E_passkeys')).success,
    ).toBe(true);
  });

  it.each([
    ['another objective', 'E_other'],
    ['no objective', null],
  ])('drops a change to a thread linked to %s', (_which, objectiveId) => {
    const event = TasksLiveEvents.threadUpdatedFor(() => 'E_passkeys');

    expect(event.schema.safeParse(ThreadUpdates.for(objectiveId)).success).toBe(
      false,
    );
  });

  it('accepts any linked thread while the page has no objective to match, and still drops a one-off', () => {
    const event = TasksLiveEvents.threadUpdatedFor(() => null);

    expect(event.schema.safeParse(ThreadUpdates.for('E_other')).success).toBe(
      true,
    );
    expect(event.schema.safeParse(ThreadUpdates.for(null)).success).toBe(false);
  });
});
