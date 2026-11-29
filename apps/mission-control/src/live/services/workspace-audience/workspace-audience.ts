/** Who belongs to the workspace and so receives its shared events. */
export interface WorkspaceAudience {
  includes(props: { userId: string }): boolean;
}

/** Every signed-in person on the instance is a member, until Dash has more than one workspace. */
export class EverySignedInPersonWorkspaceAudience implements WorkspaceAudience {
  includes(_props: { userId: string }): boolean {
    return true;
  }
}

export const workspaceAudience: WorkspaceAudience =
  new EverySignedInPersonWorkspaceAudience();
