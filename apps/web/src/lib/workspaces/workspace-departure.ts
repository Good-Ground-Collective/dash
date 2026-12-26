import { z } from 'zod';
import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import type { Workspaces } from '#lib/api/workspaces/workspaces.ts';

export const nextWorkspaceDeparturePropsSchema = z.object({
  workspaces: z.custom<Pick<Workspaces, 'switchTo'>>(),
});

/** What follows deleting or leaving a workspace. */
export interface WorkspaceDeparture {
  /** Moves the person to their next workspace, when they have one. A refused switch leaves them acting in none, from where the menu still switches. */
  moveOn(props: { from: string; workspaces: MyWorkspaces }): Promise<void>;
}

export class NextWorkspaceDeparture implements WorkspaceDeparture {
  private readonly workspaces: Pick<Workspaces, 'switchTo'>;

  constructor(props: z.input<typeof nextWorkspaceDeparturePropsSchema>) {
    this.workspaces = nextWorkspaceDeparturePropsSchema.parse(props).workspaces;
  }

  async moveOn(props: {
    from: string;
    workspaces: MyWorkspaces;
  }): Promise<void> {
    const next = props.workspaces.workspaces.find(
      ({ id }) => id !== props.from,
    );
    if (next === undefined) return;

    try {
      await this.workspaces.switchTo(next.id);
    } catch (error) {
      console.warn(
        `Mission Control did not switch workspace: ${String(error)}`,
      );
    }
  }
}
