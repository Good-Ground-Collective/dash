import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { WorkspaceSwitch } from '#src/auth/__tests__/support/workspaces/workspace-switch.ts';
import type { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

/** The people of the tasks harness: Ada and Grace, who share a workspace, and Eve, who does not. */
export class HarnessPeople {
  /** Signs Ada and Grace in, names them in `people`, and answers their cookies. */
  static async signIn(props: {
    accounts: ServiceAccountHarness;
    people: Map<string, string>;
  }): Promise<{ cookie: string; otherCookie: string }> {
    const { accounts, people } = props;
    const cookie = await accounts.signIn();
    const otherCookie = await accounts.signIn({ email: 'grace@example.com' });
    for (const [email, name] of [
      ['ada@example.com', 'Ada'],
      ['grace@example.com', 'Grace'],
    ] as const) {
      people.set(accounts.personIdOf({ email }), name);
    }
    return { cookie, otherCookie };
  }

  /** Signs in Eve, who works in a workspace of her own, and answers who she is there. */
  static async outsider(harness: TasksHarness): Promise<{
    cookie: string;
    userId: string;
    workspaceId: string;
  }> {
    const { accounts } = harness;
    const email = 'eve@example.com';
    const cookie = await accounts.signIn({ email, inNoWorkspace: true });
    const userId = accounts.personIdOf({ email });
    const workspaceId = await WorkspaceSwitch.toNew({
      accounts,
      userId,
      cookie,
    });
    return { cookie, userId, workspaceId };
  }

  /** Pairs a bench named `benchId` for Eve, in her own workspace, and answers its id. */
  static async pairOutsiderBench(
    harness: TasksHarness,
    benchId: string,
  ): Promise<string> {
    const outsider = await HarnessPeople.outsider(harness);
    const id = await harness.pairBench({ benchId, cookie: outsider.cookie });
    await harness.world.moveBench({
      benchId: id,
      workspaceId: outsider.workspaceId,
    });
    return id;
  }
}
