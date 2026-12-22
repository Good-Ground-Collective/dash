import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import { TaskBenchChoicesReader } from '#lib/server/tasks/task-bench-choices-reader.ts';

/** Mission Control sending no benches, and the default bench only when `sendsDefault`. */
class StubMissionControl {
  static client(props: { sendsDefault: boolean }): HttpTasks {
    return new HttpTasks({
      baseUrl: 'https://mc.example.test',
      fetch: async (input: URL | RequestInfo) => {
        const { pathname } = new URL(String(input));
        if (pathname === '/api/tasks/benches') {
          return Response.json({ benches: [] });
        }
        return props.sendsDefault
          ? Response.json({ defaultBenchId: null })
          : Response.json({ code: 'DOWN' }, { status: 500 });
      },
    });
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TaskBenchChoicesReader.read', () => {
  it('reads the benches with the default bench', async () => {
    const client = StubMissionControl.client({ sendsDefault: true });

    await expect(TaskBenchChoicesReader.read(client)).resolves.toEqual({
      benches: [],
      defaultBenchId: null,
    });
  });

  it('reads nothing when Mission Control does not send the default bench', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = StubMissionControl.client({ sendsDefault: false });

    await expect(TaskBenchChoicesReader.read(client)).resolves.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});
