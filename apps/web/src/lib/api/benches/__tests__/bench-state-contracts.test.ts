import { describe, expect, it } from 'vitest';
import { benchInfoSchema } from '#lib/api/benches/bench-state-contracts.ts';

const info = {
  hostname: 'studio-mac.local',
  os: { name: 'darwin', version: '15.1' },
  architecture: 'arm64',
  cpu: { model: 'Apple M3 Max', cores: 16 },
  memoryTotalBytes: 1024,
  daemonVersion: '0.3.0',
};
const runtime = { name: 'OrbStack', version: '28.5.2' };

describe('benchInfoSchema tasks.sandbox', () => {
  it.each([
    { sandbox: { ready: true, runtime } },
    { sandbox: { ready: false, reason: 'Docker is not running' } },
  ])('keeps $sandbox', ({ sandbox }) => {
    const parsed = benchInfoSchema.parse({ ...info, tasks: { sandbox } });

    expect(parsed.tasks?.sandbox).toEqual(sandbox);
  });

  it.each([
    { tasks: undefined },
    { tasks: null },
    { tasks: 'yes' },
    { tasks: {} },
    { tasks: { sandbox: null } },
    { tasks: { sandbox: 'ready' } },
    { tasks: { sandbox: {} } },
    { tasks: { sandbox: { ready: 'true', runtime } } },
  ])('reads $tasks as no sandbox, keeping the report', ({ tasks }) => {
    const parsed = benchInfoSchema.parse({ ...info, tasks });

    expect(parsed.hostname).toBe(info.hostname);
    expect(parsed.tasks?.sandbox).toBeUndefined();
  });

  it.each([
    { part: 'reason', value: null },
    { part: 'reason', value: 7 },
    { part: 'runtime', value: null },
    { part: 'runtime', value: 'OrbStack' },
    { part: 'runtime', value: { name: 'OrbStack' } },
  ])('drops only a $part of $value', ({ part, value }) => {
    const parsed = benchInfoSchema.parse({
      ...info,
      tasks: { sandbox: { ready: false, [part]: value } },
    });

    expect(parsed.tasks?.sandbox?.ready).toBe(false);
    expect(parsed.tasks?.sandbox).not.toHaveProperty(part, value);
  });
});
