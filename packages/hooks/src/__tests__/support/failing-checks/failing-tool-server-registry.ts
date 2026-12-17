import { vi } from 'vitest';

import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import type { ToolServerRegistry } from '#src/services/tool-server-registry/tool-server-registry.js';

/** A tool server registry whose question "is it running?" cannot be answered. */
export class FailingToolServerRegistry implements ToolServerRegistry {
  readonly isRunning = vi
    .fn<(claudePid: number | undefined) => boolean>()
    .mockThrow(new CheckFailedError('no record of a tool server'));

  register(): void {
    return;
  }

  unregister(): void {
    return;
  }
}
