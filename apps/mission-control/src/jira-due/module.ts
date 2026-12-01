import {
  dueWorkCapability,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  DrizzleRateLimitPauseRepository,
  type RateLimitPauseRepository,
} from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import {
  DrizzleJiraDueTargetRepository,
  type JiraDueTargetRepository,
} from '#src/jira-due/repositories/jira-due-targets/jira-due-target-repository.ts';
import type { JiraDueAttention } from '#src/jira-due/services/jira-due-attention/jira-due-attention.ts';
import { TrackedJiraDueSync } from '#src/jira-due/services/jira-due-sync/jira-due-sync.ts';
import { JiraDueWorkflows } from '#src/jira-due/services/jira-due-workflows/jira-due-workflows.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const jiraDueModulePropsSchema = z.object({
  registry: z.custom<IntegrationRegistry>(),
  vault: z
    .custom<Pick<JiraSiteVault, 'open'>>()
    .nullable()
    .describe('Null when Jira tokens are off, which leaves every site unread.'),
  targets: z.custom<JiraDueTargetRepository>(),
  pauses: z.custom<RateLimitPauseRepository>(),
  attention: z.custom<JiraDueAttention>(),
});

/**
 * Jira issues assigned to a person and due by the end of the week, read from each of their
 * Jira connections every 15 minutes and raised as Needs you items until they are done,
 * reassigned or no longer due this week.
 */
export class JiraDueModule implements WorkflowModule {
  readonly sync: TrackedJiraDueSync;
  private readonly workflows: JiraDueWorkflows;

  constructor(input: z.input<typeof jiraDueModulePropsSchema>) {
    const props = jiraDueModulePropsSchema.parse(input);
    this.sync = new TrackedJiraDueSync({
      reader:
        props.registry
          .offering(dueWorkCapability)
          .find(({ integration }) => integration.provider === 'jira')
          ?.implementation ?? null,
      vault: props.vault,
      targets: props.targets,
      pauses: props.pauses,
      attention: props.attention,
    });
    this.workflows = new JiraDueWorkflows({ sync: this.sync });
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
  }

  /** Wires the module from what the composition root already holds. */
  static on(props: {
    database: Database;
    integrations: { registry: IntegrationRegistry };
    vaults: { jiraSites: Pick<JiraSiteVault, 'open'> | null };
    agents: { jiraDueAttention: JiraDueAttention };
  }): JiraDueModule {
    return new JiraDueModule({
      registry: props.integrations.registry,
      vault: props.vaults.jiraSites,
      targets: new DrizzleJiraDueTargetRepository({ database: props.database }),
      pauses: new DrizzleRateLimitPauseRepository({ database: props.database }),
      attention: props.agents.jiraDueAttention,
    });
  }
}
