import { JiraDueModule } from '#src/jira-due/module.ts';
import { MentionsModule } from '#src/mentions/module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

/** The modules that read connected trackers on a schedule, built from what the composition root already holds. */
export class TrackerWorkflowModules {
  static on(props: {
    database: Parameters<typeof JiraDueModule.on>[0]['database'];
    integrations: Parameters<typeof JiraDueModule.on>[0]['integrations'] &
      Parameters<typeof MentionsModule.on>[0]['integrations'];
    vaults: Parameters<typeof JiraDueModule.on>[0]['vaults'] &
      Parameters<typeof MentionsModule.on>[0]['vaults'];
    agents: Parameters<typeof JiraDueModule.on>[0]['agents'];
    connections: Parameters<typeof MentionsModule.on>[0]['connections'];
    webhookEvents: Parameters<typeof MentionsModule.on>[0]['webhookEvents'];
  }): WorkflowModule[] {
    return [JiraDueModule.on(props), MentionsModule.on(props)];
  }
}
