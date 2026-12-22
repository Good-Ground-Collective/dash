import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlTaskSettingsLoader } from '#lib/server/tasks/task-settings-loader.ts';
import {
  TaskVisit,
  benches,
} from '#lib/server/tasks/__tests__/support/task-visit.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlTaskSettingsLoader.read', () => {
  it('reads the benches and the default bench', async () => {
    const visit = new TaskVisit({ path: '/settings/tasks', answers: benches });

    const read = await new MissionControlTaskSettingsLoader({
      apiBaseUrl: 'https://mc.example.test',
    }).read(visit.event);

    expect(read?.defaultBenchId).toBe('30000000-0000-4000-8000-000000000001');
    expect(read?.benches.map(({ name }) => name)).toEqual(['Studio Mac']);
  });

  it('reads nothing when Mission Control sends nothing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const visit = new TaskVisit({ path: '/settings/tasks', answers: {} });

    await expect(
      new MissionControlTaskSettingsLoader({
        apiBaseUrl: 'https://mc.example.test',
      }).read(visit.event),
    ).resolves.toBeNull();
  });
});
