import { createHash } from 'node:crypto';
import { z } from 'zod';
import { E2ePortOutOfRangeError } from '#support/projects/e2e-port-errors.ts';

const slotWidth = 200;
const lowestUsablePort = 1024;
const highestAllowedPort = 49_151;
const busyLocalPorts = [3000, 5173, 5432, 8080];

interface PortBounds {
  lowest: number;
  highest: number;
}

/** Moves every e2e web and stub port by one offset so runs from separate worktrees can share a machine. */
export class E2ePortOffset {
  /**
   * The offset for this run, given every base port the run will listen on
   * (stub ports included). CI always gets zero. Elsewhere an explicit
   * `DASH_E2E_PORT_OFFSET` wins, and without one the offset comes from the
   * workspace path, so each worktree keeps the same ports across Playwright's
   * main process and its workers.
   */
  static resolve(props: {
    basePorts: readonly number[];
    explicitOffset: string | undefined;
    ci: boolean;
    workspacePath: string;
  }): number {
    const bounds = E2ePortOffset.boundsOf(props.basePorts);

    if (props.ci) {
      return 0;
    }

    if (props.explicitOffset !== undefined && props.explicitOffset !== '') {
      return z.coerce
        .number()
        .int()
        .min(0)
        .max(highestAllowedPort - bounds.highest)
        .parse(props.explicitOffset);
    }

    return E2ePortOffset.derive(props.workspacePath, props.basePorts);
  }

  /** A stable offset for `workspacePath` whose shifted `basePorts` avoid busy local ports and the ephemeral range. */
  static derive(workspacePath: string, basePorts: readonly number[]): number {
    const slots = E2ePortOffset.freeSlots(E2ePortOffset.boundsOf(basePorts));
    const digest = createHash('sha256').update(workspacePath).digest();
    const slot = slots[digest.readUInt32BE(0) % slots.length] ?? 1;

    return slot * slotWidth;
  }

  /** `port` moved by `offset`. */
  static shiftPort(offset: number, port: number): number {
    return port + offset;
  }

  /** A copy of `project` whose port is moved by `offset`. */
  static shiftProject<T extends { port: number }>(
    offset: number,
    project: T,
  ): T {
    return { ...project, port: E2ePortOffset.shiftPort(offset, project.port) };
  }

  private static boundsOf(basePorts: readonly number[]): PortBounds {
    for (const port of basePorts) {
      if (port < lowestUsablePort || port > highestAllowedPort) {
        throw new E2ePortOutOfRangeError(port);
      }
    }

    return {
      lowest: Math.min(...basePorts),
      highest: Math.max(...basePorts),
    };
  }

  private static freeSlots(bounds: PortBounds): number[] {
    const slots: number[] = [];

    for (
      let slot = 1;
      bounds.highest + slot * slotWidth <= highestAllowedPort;
      slot += 1
    ) {
      const low = bounds.lowest + slot * slotWidth;
      const high = bounds.highest + slot * slotWidth;
      const clashes = busyLocalPorts.some(
        (port) => port >= low && port <= high,
      );

      if (!clashes) {
        slots.push(slot);
      }
    }

    return slots;
  }
}
