import { describe, expect, it } from 'vitest';

import { SharedFixtures } from '#src/messages/__tests__/support/shared-fixtures.js';
import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import { benchInfo } from '#src/messages/bench-info.js';

await MessageContract.describe(benchInfo);

const fixtures = await SharedFixtures.load(benchInfo);
const validateJsonSchema = await SharedFixtures.compileJsonSchema(benchInfo);

const envelope = {
  schemaVersion: '1.2',
  kind: 'bench.info',
  id: '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f',
  emittedAt: '2026-12-20T09:30:00Z',
};
const payload = {
  hostname: 'bench-01',
  os: { name: 'linux', version: '6.8.0' },
  architecture: 'amd64',
  cpu: { model: 'AMD Ryzen 9 7950X', cores: 32 },
  memoryTotalBytes: 68719476736,
  daemonVersion: '0.1.0',
};

describe('benchInfo tasks', () => {
  it('parses a message without tasks, as a 1.1 sender sends it', () => {
    const message = { ...envelope, schemaVersion: '1.1', payload };

    expect(benchInfo.schema.safeParse(message).success).toBe(true);
    expect(validateJsonSchema(message)).toBe(true);
  });

  it('parses a ready bench and a bench that is not ready', () => {
    const tool = { path: '/usr/bin/node', version: '22.0.0' };
    const ready = { ready: true, node: tool, claude: tool, git: tool };
    const notReady = { ready: false, reason: 'Node is missing' };

    for (const tasks of [ready, notReady]) {
      const message = { ...envelope, payload: { ...payload, tasks } };

      expect(benchInfo.schema.safeParse(message).success).toBe(true);
      expect(validateJsonSchema(message)).toBe(true);
    }
  });

  it.each([
    { reason: 'Node is missing' },
    { ready: true, reason: 'r'.repeat(501) },
    { ready: true, node: { path: '/usr/bin/node' } },
    { ready: true, git: { path: 'p'.repeat(1025), version: '2.45.0' } },
  ])('fails to parse tasks %o', (tasks) => {
    const message = { ...envelope, payload: { ...payload, tasks } };

    expect(benchInfo.schema.safeParse(message).success).toBe(false);
    expect(validateJsonSchema(message)).toBe(false);
  });
});

describe('benchInfo tasks.sandbox', () => {
  it('parses a 1.5 message, whose tasks have no sandbox', () => {
    const message = {
      ...envelope,
      schemaVersion: '1.5',
      payload: { ...payload, tasks: { ready: true, personal: true } },
    };

    expect(benchInfo.schema.safeParse(message).success).toBe(true);
    expect(validateJsonSchema(message)).toBe(true);
  });

  it('parses a 1.6 message, whose sandbox says nothing of running tasks', () => {
    const message = {
      ...envelope,
      schemaVersion: '1.6',
      payload: {
        ...payload,
        tasks: { ready: true, sandbox: { ready: true } },
      },
    };

    expect(benchInfo.schema.safeParse(message).success).toBe(true);
    expect(validateJsonSchema(message)).toBe(true);
  });
});

describe.each(['1.7', '1.8'])('benchInfo from a %s sender', (version) => {
  it('parses a full message unchanged, in Zod and in the JSON Schema', () => {
    const name = `valid/full-${version.replace('.', '-')}.json`;
    const full = fixtures.find(({ file }) => file === name);
    const message = structuredClone(full?.message);

    expect(full).toBeDefined();
    expect(benchInfo.schema.parse(message)).toStrictEqual(full?.message);
    expect(validateJsonSchema(message)).toBe(true);
    expect(message).toStrictEqual(full?.message);
  });
});
