import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';

/** Moves a signed-in person to another workspace. */
export class WorkspaceSwitch {
  /** Creates a workspace `userId` owns, switches the session of `cookie` to it, and answers its id. */
  static async toNew(props: {
    accounts: ServiceAccountHarness;
    userId: string;
    cookie: string;
  }): Promise<string> {
    const workspace = await props.accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: props.userId,
    });
    await props.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie: props.cookie }),
      workspaceId: workspace.id,
    });
    return workspace.id;
  }
}
