import { afterEach, beforeEach, vi } from 'vitest';
import { z } from 'zod';

import { studioMac } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { BenchesHarness } from '#src/benches/__tests__/support/benches-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Two benches both called `studio-mac`: Ada's in the founding workspace and Grace's in hers. */
export class PairedTwins {
  /** Pairs fresh twins before each test of the enclosing block and takes them down after it, answering the running test's pair. */
  static forEachTest() {
    let twins: Awaited<ReturnType<typeof PairedTwins.start>> | undefined;
    beforeEach(async () => {
      twins = await PairedTwins.start();
    });
    afterEach(async () => {
      vi.useRealTimers();
      await twins?.served.stop();
    });
    return () => {
      if (twins === undefined) {
        throw new TypeError('The twin benches were never paired');
      }
      return twins;
    };
  }

  /** Starts Mission Control at noon on 30 November and pairs both benches. */
  static async start() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
    const served = await BenchesHarness.start();
    const cookie = await served.accounts.memberOfAnotherWorkspace();
    const ada = await served.harnessUpdatingAuthorizationFor(studioMac);
    const grace = await served.harnessUpdatingAuthorizationFor(
      studioMac,
      cookie,
    );
    const graceWorkspaceId = z
      .uuid()
      .parse(
        served.accounts.tables.workspace.find(
          ({ id }) => id !== foundingWorkspaceId,
        )?.id,
      );
    return {
      served,
      ada: {
        cookie: served.cookie,
        authorization: ada,
        workspaceId: foundingWorkspaceId,
      },
      grace: { cookie, authorization: grace, workspaceId: graceWorkspaceId },
    };
  }
}
