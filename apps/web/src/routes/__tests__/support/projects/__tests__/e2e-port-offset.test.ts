import { describe, expect, it } from 'vitest';
import { E2ePortOutOfRangeError } from '#support/projects/e2e-port-errors.ts';
import { E2ePortOffset } from '#support/projects/e2e-port-offset.ts';

const workspace = '/work/dash/apps/web';
const basePorts = [4319, 4320, 4420, 4453];

describe('E2ePortOffset', () => {
  it('keeps every port unchanged in CI even when an offset is set', () => {
    expect(
      E2ePortOffset.resolve({
        basePorts,
        explicitOffset: '600',
        ci: true,
        workspacePath: workspace,
      }),
    ).toBe(0);
  });

  it('uses the explicit offset outside CI, including zero', () => {
    const resolve = (explicitOffset: string): number =>
      E2ePortOffset.resolve({
        basePorts,
        explicitOffset,
        ci: false,
        workspacePath: workspace,
      });

    expect(resolve('600')).toBe(600);
    expect(resolve('0')).toBe(0);
  });

  it('rejects an offset that would push a port into the ephemeral range', () => {
    expect(() =>
      E2ePortOffset.resolve({
        basePorts,
        explicitOffset: '48000',
        ci: false,
        workspacePath: workspace,
      }),
    ).toThrow();
  });

  it('derives the same offset for the same workspace and spreads different ones', () => {
    const derive = (workspacePath: string): number =>
      E2ePortOffset.resolve({
        basePorts,
        explicitOffset: undefined,
        ci: false,
        workspacePath,
      });

    expect(derive(workspace)).toBe(derive(workspace));
    expect(derive(workspace)).toBeGreaterThan(0);

    const offsets = new Set(
      Array.from({ length: 20 }, (_, index) => derive(`/wt/agent-${index}`)),
    );

    expect(offsets.size).toBeGreaterThan(10);
  });

  it('never lands a derived port on a busy local port or the ephemeral range', () => {
    const busy = [3000, 5173, 5432, 8080, 54_329];

    for (let index = 0; index < 500; index += 1) {
      const offset = E2ePortOffset.derive(`/wt/agent-${index}`, basePorts);

      expect(offset).toBeGreaterThan(0);
      expect(4453 + offset).toBeLessThan(49_152);
      for (const port of busy) {
        expect(port < 4319 + offset || port > 4453 + offset).toBe(true);
      }
    }
  });
});

describe('E2ePortOffset base ports', () => {
  it('accepts base ports inside the registered range', () => {
    expect(() =>
      E2ePortOffset.resolve({
        basePorts: [1024, 4319, 49_151],
        explicitOffset: '0',
        ci: false,
        workspacePath: workspace,
      }),
    ).not.toThrow();
  });

  it('rejects a base port outside the registered range with a named error', () => {
    const resolveWith = (ports: number[]): number =>
      E2ePortOffset.resolve({
        basePorts: ports,
        explicitOffset: undefined,
        ci: true,
        workspacePath: workspace,
      });

    expect(() => resolveWith([4319, 80])).toThrow(E2ePortOutOfRangeError);
    expect(() => resolveWith([4319, 60_000])).toThrow(
      expect.objectContaining({ name: 'E2ePortOutOfRangeError', port: 60_000 }),
    );
  });
});
