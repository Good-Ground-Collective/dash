import { otherBench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { WorkspaceSwitch } from '#src/auth/__tests__/support/workspaces/workspace-switch.ts';
import type { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';

/** Grace, working in a workspace of their own, with a bench key there. */
export class ElsewhereBench {
  static async create(served: MissionsHarness): Promise<{
    workspaceId: string;
    cookie: string;
    authorization: string;
  }> {
    const cookie = await served.accounts.signIn({ email: 'grace@example.com' });
    const workspaceId = await WorkspaceSwitch.toNew({
      accounts: served.accounts,
      userId: served.accounts.personIdOf({ email: 'grace@example.com' }),
      cookie,
    });
    const authorization = await served.keyFor(otherBench, cookie);
    return { workspaceId, cookie, authorization };
  }
}
