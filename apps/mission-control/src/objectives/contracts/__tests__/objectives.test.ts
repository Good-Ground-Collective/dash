import { describe, expect, it } from 'vitest';
import {
  epicTasksSchema,
  objectivesConnectionSchema,
} from '#src/objectives/contracts/objectives.ts';

const task = {
  id: 'I_1',
  title: 'Hash recovery codes',
  url: 'https://github.com/acme/app/issues/1',
  state: 'open',
  statusName: 'To do',
  stage: 'todo',
  assignees: [],
};

describe('epicTasksSchema', () => {
  it('carries every task URL beside the capped list', () => {
    const tasks = epicTasksSchema.parse({
      items: [task],
      total: 2,
      urls: [
        'https://github.com/acme/app/issues/1',
        'https://github.com/acme/app/issues/2',
      ],
    });

    expect(tasks.urls).toHaveLength(2);
  });

  it('refuses a task list without its URLs', () => {
    expect(epicTasksSchema.safeParse({ items: [task], total: 1 }).success).toBe(
      false,
    );
  });

  it('refuses a URL that is not one', () => {
    expect(
      epicTasksSchema.safeParse({ items: [], total: 1, urls: ['issue 1'] })
        .success,
    ).toBe(false);
  });
});

describe('objectivesConnectionSchema', () => {
  const connection = {
    id: '5f1d1a4e-9c3b-4a57-8f0e-2b7c61d0a111',
    provider: 'github',
    accountLogin: 'acme',
    site: null,
    lastSyncedAt: null,
    lastAttemptedAt: '2026-11-26T12:00:00.000Z',
    lastError: null,
    truncated: null,
    droppedKeys: [],
  };

  it('carries the provider the connection reads', () => {
    expect(objectivesConnectionSchema.parse(connection).provider).toBe(
      'github',
    );
  });

  it('refuses a connection without a provider', () => {
    const { provider: _omitted, ...bare } = connection;

    expect(objectivesConnectionSchema.safeParse(bare).success).toBe(false);
  });

  it('refuses a provider that is not an id', () => {
    expect(
      objectivesConnectionSchema.safeParse({
        ...connection,
        provider: 'Git Hub',
      }).success,
    ).toBe(false);
  });
});
