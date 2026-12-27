import { startLineSchema } from '#src/protocol/contracts/start-line.schema.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';

export const fixedNow = '2026-01-01T00:00:00.000Z';

/** The mission a mission chat's `start` line names. */
export const sampleMission = { scope: 'epic', id: '1197' } as const;

export type StartOverrides = Partial<
  Record<
    keyof StartLine,
    | string
    | number
    | StartLine['earlier']
    | StartLine['links']
    | StartLine['agent']
    | StartLine['mission']
    | StartLine['restriction']
    | StartLine['boxed']
    | undefined
  >
>;

/** Builds `start` lines as the daemon writes them. */
export class StartLines {
  /** A valid `start` line as JSON text; `overrides` replaces or adds fields. */
  text(overrides: StartOverrides = {}): string {
    return JSON.stringify({
      type: 'start',
      protocol: 1,
      taskId: 'task-1',
      question: 'How does the lease work?',
      earlier: [],
      cwd: '/work/task-1',
      links: {},
      deadline: '2026-01-01T00:30:00.000Z',
      timeLimitMs: 1_800_000,
      permissionTimeoutMs: 900_000,
      claudePath: '/usr/local/bin/claude',
      ...overrides,
    });
  }

  /** The same line parsed, for tests that need a typed start. */
  parsed(overrides: StartOverrides = {}): StartLine {
    return startLineSchema.parse(JSON.parse(this.text(overrides)));
  }
}
