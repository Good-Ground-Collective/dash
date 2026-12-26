import { z } from 'zod';
import type { WorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';
import type { Workspaces } from '#lib/api/workspaces/workspaces.ts';

export const newWorkspaceCreationPropsSchema = z.object({
  administration: z.custom<Pick<WorkspaceAdministration, 'create'>>(),
  workspaces: z.custom<Pick<Workspaces, 'switchTo'>>(),
});

/** `unswitched` means the workspace exists but the person still acts where they did. */
export type WorkspaceCreationOutcome =
  | { kind: 'switched' }
  | { kind: 'unswitched'; workspaceId: string }
  | { kind: 'failed' };

/** Creating a workspace and moving the person into it. */
export interface WorkspaceCreation {
  create(props: { name: string }): Promise<WorkspaceCreationOutcome>;
  /** For a workspace that was created but not switched to, so it is never created twice. */
  switchTo(props: { workspaceId: string }): Promise<WorkspaceCreationOutcome>;
}

export class NewWorkspaceCreation implements WorkspaceCreation {
  private readonly administration: Pick<WorkspaceAdministration, 'create'>;
  private readonly workspaces: Pick<Workspaces, 'switchTo'>;

  constructor(props: z.input<typeof newWorkspaceCreationPropsSchema>) {
    const valid = newWorkspaceCreationPropsSchema.parse(props);
    this.administration = valid.administration;
    this.workspaces = valid.workspaces;
  }

  async create(props: { name: string }): Promise<WorkspaceCreationOutcome> {
    try {
      const created = await this.administration.create(props);
      return created.switched
        ? { kind: 'switched' }
        : await this.switchTo({ workspaceId: created.workspaceId });
    } catch (error) {
      console.warn(
        `Mission Control did not create the workspace: ${String(error)}`,
      );
      return { kind: 'failed' };
    }
  }

  async switchTo(props: {
    workspaceId: string;
  }): Promise<WorkspaceCreationOutcome> {
    try {
      await this.workspaces.switchTo(props.workspaceId);
      return { kind: 'switched' };
    } catch (error) {
      console.warn(
        `Mission Control did not switch workspace: ${String(error)}`,
      );
      return { kind: 'unswitched', workspaceId: props.workspaceId };
    }
  }
}
