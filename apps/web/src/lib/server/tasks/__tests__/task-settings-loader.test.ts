import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskBenchSettingsEntry } from '#lib/api/tasks/task-contracts.ts';
import { MissionControlTaskSettingsLoader } from '#lib/server/tasks/task-settings-loader.ts';
import {
  TaskVisit,
  benches,
} from '#lib/server/tasks/__tests__/support/task-visit.ts';

const studio = '30000000-0000-4000-8000-000000000001';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Reads Settings → Tasks with Mission Control answering the settings route with `settings`. */
class Reading {
  static of(settings: {
    defaultBenchId: string | null;
    benches: TaskBenchSettingsEntry[];
  }) {
    const visit = new TaskVisit({
      path: '/settings/tasks',
      answers: {
        ...benches,
        '/api/tasks/settings': { status: 200, body: settings },
      },
    });
    return new MissionControlTaskSettingsLoader({
      apiBaseUrl: 'https://mc.example.test',
    }).read(visit.event);
  }
}

describe('MissionControlTaskSettingsLoader.read', () => {
  it('reads the benches and the default bench', async () => {
    const visit = new TaskVisit({ path: '/settings/tasks', answers: benches });

    const read = await new MissionControlTaskSettingsLoader({
      apiBaseUrl: 'https://mc.example.test',
    }).read(visit.event);

    expect(read?.defaultBenchId).toBe(studio);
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

describe('MissionControlTaskSettingsLoader.read limits', () => {
  it('passes Mission Control’s limits through, defaults included', async () => {
    const filled = {
      benchId: studio,
      taskTimeLimitMinutes: 30,
      chatSilenceLimitMinutes: 60,
      chatIdleTimeoutMinutes: 15,
      maxSlots: 2,
    };

    const read = await Reading.of({ defaultBenchId: null, benches: [filled] });

    expect(read?.limits).toEqual([filled]);
  });

  it('gives a listed bench with no settings entry no limits', async () => {
    const read = await Reading.of({ defaultBenchId: null, benches: [] });

    expect(read?.limits).toEqual([]);
  });

  it('gives a bench chosen for its own limits', async () => {
    const own = {
      benchId: studio,
      taskTimeLimitMinutes: 90,
      chatSilenceLimitMinutes: 120,
      chatIdleTimeoutMinutes: 5,
      maxSlots: 6,
    };

    const read = await Reading.of({ defaultBenchId: null, benches: [own] });

    expect(read?.limits).toEqual([own]);
  });
});
