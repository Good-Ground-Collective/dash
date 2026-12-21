import { randomUUID } from 'node:crypto';

import type {
  TaskResult,
  TaskUpdate,
} from '@good-ground-collective/agentic-communication-standards';

/** The `task.update` and `task.result` envelopes a bench daemon posts. */
export class BenchTaskEnvelopes {
  static update(payload: TaskUpdate['payload']): TaskUpdate {
    return {
      schemaVersion: '1.0',
      kind: 'task.update',
      id: randomUUID(),
      emittedAt: '2026-03-01T10:00:00.000Z',
      payload,
    };
  }

  static result(payload: TaskResult['payload']): TaskResult {
    return {
      schemaVersion: '1.0',
      kind: 'task.result',
      id: randomUUID(),
      emittedAt: '2026-03-01T10:00:00.000Z',
      payload,
    };
  }
}
