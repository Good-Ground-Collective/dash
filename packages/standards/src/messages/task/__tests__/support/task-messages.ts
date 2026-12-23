const envelope = {
  schemaVersion: '1.0',
  id: '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f',
  emittedAt: '2026-12-20T09:30:00Z',
};
const assigned = {
  taskId: 'task-1',
  claimId: 'claim-1',
  threadId: 'thread-1',
  ownerId: 'owner-1',
  kind: 'research',
  question: 'Why is the build slow?',
  earlier: [],
  links: {},
  leaseExpiresAt: '2026-12-20T09:32:00Z',
  limits: { maxRunSeconds: 1800, permissionWaitSeconds: 900 },
  queuedAt: '2026-12-20T09:29:00Z',
};
const update = { taskId: 'task-1', claimId: 'claim-1', state: 'running' };
const result = {
  taskId: 'task-1',
  claimId: 'claim-1',
  outcome: 'done',
  startedAt: '2026-12-20T09:30:00Z',
  endedAt: '2026-12-20T09:40:00Z',
};

type Json = string | number | boolean | Json[] | { [key: string]: Json };
type Payload = Record<string, Json>;

/** Builds whole task messages around the payload fields a test cares about. */
export class TaskMessages {
  static assigned(payload: Payload) {
    return {
      ...envelope,
      kind: 'task.assigned',
      payload: { ...assigned, ...payload },
    };
  }

  static update(payload: Payload) {
    return {
      ...envelope,
      kind: 'task.update',
      payload: { ...update, ...payload },
    };
  }

  static result(payload: Payload) {
    return {
      ...envelope,
      kind: 'task.result',
      payload: { ...result, ...payload },
    };
  }

  static earlierTurns(count: number) {
    return Array.from({ length: count }, () => TaskMessages.turn('a'));
  }

  static permissionWait(permissionWaitSeconds: number) {
    return { limits: { maxRunSeconds: 1800, permissionWaitSeconds } };
  }

  static rateLimit(reading: Payload) {
    return TaskMessages.update({
      rateLimit: {
        status: 'allowed',
        observedAt: '2026-12-20T09:30:00Z',
        ...reading,
      },
    });
  }

  static turn(answer: string) {
    return { taskId: 'task-0', question: 'Before?', answer };
  }
}
