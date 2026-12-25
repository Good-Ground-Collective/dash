import type { SetupChecklistReport } from '#src/onboarding/contracts/setup-checklist.ts';

const githubProvider = 'github';

/** Whether Dash can read a provider for a workspace through any connection that isn't suspended. */
export interface ConnectionPresence {
  exists(props: { provider: string; workspaceId: string }): Promise<boolean>;
}

/** Whether any connection's tracker has given Dash an initiative, in any status. */
export interface InitiativePresence {
  anyInitiative(): Promise<boolean>;
}

export interface SetupChecklist {
  /** Each item's status, read fresh so an item ticks off as soon as its condition holds. */
  report(props: { workspaceId: string }): Promise<SetupChecklistReport>;
}

/**
 * The setup checklist home shows. GitHub counts as connected once the workspace has any
 * GitHub connection, owned or guest, whoever made it, and the first initiative as made once
 * any read stored one, in any workspace.
 */
export class SourcedSetupChecklist implements SetupChecklist {
  private readonly connections: ConnectionPresence;
  private readonly initiatives: InitiativePresence;

  constructor(props: {
    connections: ConnectionPresence;
    initiatives: InitiativePresence;
  }) {
    this.connections = props.connections;
    this.initiatives = props.initiatives;
  }

  async report(props: {
    workspaceId: string;
  }): Promise<SetupChecklistReport> {
    const [connected, initiative] = await Promise.all([
      this.connections.exists({
        provider: githubProvider,
        workspaceId: props.workspaceId,
      }),
      this.initiatives.anyInitiative(),
    ]);

    return {
      items: [
        { id: 'connectGitHub', done: connected },
        { id: 'createInitiative', done: initiative },
      ],
    };
  }
}
