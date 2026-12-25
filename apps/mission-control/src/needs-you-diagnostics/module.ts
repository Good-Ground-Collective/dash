import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  DrizzleNeedsYouItemRepository,
  type NeedsYouItemRepository,
} from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { DrizzleLinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { DrizzleGithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import {
  DrizzleMajorBreakDecisionRepository,
  type MajorBreakDecisionRepository,
} from '#src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts';
import {
  type GithubWorkCounts,
  RecordedGithubWorkCounts,
} from '#src/github-feed/services/github-work-counts/github-work-counts.ts';
import {
  DrizzleMentionVerdictRepository,
  type MentionVerdictRepository,
} from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import { NeedsYouDiagnosticsRoutes } from '#src/needs-you-diagnostics/exposures/needs-you-diagnostics-routes/needs-you-diagnostics-routes.ts';
import { SourcedNeedsYouDiagnosticsReport } from '#src/needs-you-diagnostics/services/needs-you-diagnostics-report/needs-you-diagnostics-report.ts';
import {
  DrizzleObjectiveOrphanRepository,
  type ObjectiveOrphanRepository,
} from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const needsYouDiagnosticsModulePropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  verdicts: z.custom<MentionVerdictRepository>(),
  decisions: z.custom<MajorBreakDecisionRepository>(),
  github: z.custom<GithubWorkCounts>(),
  orphans: z.custom<ObjectiveOrphanRepository>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * Explains an empty Needs you: `GET /needs-you/diagnostics` lists what Dash considered for
 * the signed-in person over the last 7 days, agent questions, mentions and failing
 * default-branch workflows, with what it decided about each and why, and counts the kinds
 * Needs you no longer raises. It reads through the repositories of the modules that own each
 * source and changes nothing.
 */
export class NeedsYouDiagnosticsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof needsYouDiagnosticsModulePropsSchema>) {
    const props = needsYouDiagnosticsModulePropsSchema.parse(input);
    const routes = new NeedsYouDiagnosticsRoutes({
      report: new SourcedNeedsYouDiagnosticsReport(props),
      identity: props.identity,
      workspaces: props.workspaces,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from the database, the sign-in and the workspaces the composition root already holds. */
  static on(props: {
    database: Database;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): NeedsYouDiagnosticsModule {
    const { database } = props;
    return new NeedsYouDiagnosticsModule({
      items: new DrizzleNeedsYouItemRepository({ database }),
      verdicts: new DrizzleMentionVerdictRepository({ database }),
      decisions: new DrizzleMajorBreakDecisionRepository({ database }),
      github: new RecordedGithubWorkCounts({
        reader: new DrizzleGithubRecordReader({ database }),
        linkedAccounts: new DrizzleLinkedAccountRepository({ database }),
      }),
      orphans: new DrizzleObjectiveOrphanRepository({ database }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }
}
