import { createHash } from 'node:crypto';
import { z } from 'zod';

const slotWidth = 200;
const lowestPort = 4319;
const highestPort = 4453;
const highestAllowedPort = 49_151;
const busyLocalPorts = [3000, 5173, 5432, 8080];

const ExplicitOffsetSchema = z.coerce
  .number()
  .int()
  .min(0)
  .max(highestAllowedPort - highestPort);

/** Moves every e2e web and stub port by one offset so runs from separate worktrees can share a machine. */
export class E2ePortOffset {
  /**
   * The offset for this run. CI always gets zero. Elsewhere an explicit
   * `DASH_E2E_PORT_OFFSET` wins, and without one the offset comes from the
   * workspace path, so each worktree keeps the same ports across Playwright's
   * main process and its workers.
   */
  static resolve(props: {
    explicitOffset: string | undefined;
    ci: boolean;
    workspacePath: string;
  }): number {
    if (props.ci) {
      return 0;
    }

    if (props.explicitOffset !== undefined && props.explicitOffset !== '') {
      return ExplicitOffsetSchema.parse(props.explicitOffset);
    }

    return E2ePortOffset.derive(props.workspacePath);
  }

  /** A stable offset for `workspacePath` whose port block avoids busy local ports and the ephemeral range. */
  static derive(workspacePath: string): number {
    const slots = E2ePortOffset.freeSlots();
    const digest = createHash('sha256').update(workspacePath).digest();
    const slot = slots[digest.readUInt32BE(0) % slots.length] ?? 1;

    return slot * slotWidth;
  }

  private static freeSlots(): number[] {
    const slots: number[] = [];

    for (
      let slot = 1;
      highestPort + slot * slotWidth <= highestAllowedPort;
      slot += 1
    ) {
      const low = lowestPort + slot * slotWidth;
      const high = highestPort + slot * slotWidth;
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
