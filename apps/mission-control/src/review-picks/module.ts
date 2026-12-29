import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  DrizzlePullDetailsRepository,
  type PullDetailsRepository,
} from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import {
  IgnoringReviewRequestWatch,
  type ReviewRequestFeed,
  type ReviewRequestWatch,
} from '#src/github-feed/services/review-request-watch/review-request-watch.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { ReviewPickSettings } from '#src/platform/definitions/config/review-pick-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { ReviewPicksRoutes } from '#src/review-picks/exposures/review-picks-routes/review-picks-routes.ts';
import {
  DrizzleReviewPickSetsRepository,
  type ReviewPickSetsRepository,
} from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-repository.ts';
import {
  DrizzleReviewPickSpendRepository,
  type ReviewPickSpendRepository,
} from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import {
  DrizzleReviewPickTriggersRepository,
  type ReviewPickTriggersRepository,
} from '#src/review-picks/repositories/review-pick-triggers/review-pick-triggers-repository.ts';
import {
  type ReviewPickBudget,
  SpendReviewPickBudget,
} from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import {
  BudgetedReviewPicking,
  type ReviewPicking,
} from '#src/review-picks/services/review-picking/review-picking.ts';
import { OpenAiReviewPicker } from '#src/review-picks/services/review-picker/review-picker.ts';
import {
  type ReviewPickReevaluationThrottle,
  WindowReviewPickReevaluationThrottle,
} from '#src/review-picks/services/review-pick-reevaluation-throttle/review-pick-reevaluation-throttle.ts';
import { ReviewPickRequests } from '#src/review-picks/services/review-pick-requests/review-pick-requests.ts';
import {
  DbosReviewPickWorkflows,
  type ReviewPickWorkflows,
} from '#src/review-picks/services/review-pick-workflows/review-pick-workflows.ts';
import { DbosReviewPickSpendRetention } from '#src/review-picks/services/review-pick-spend-retention/review-pick-spend-retention.ts';
import {
  DrizzleOwnerTimeZoneReader,
  type OwnerTimeZoneReader,
} from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const reviewPicksModulePropsSchema = z.object({
  spend: z.custom<ReviewPickSpendRepository>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  pickSets: z.custom<ReviewPickSetsRepository>(),
  triggers: z.custom<ReviewPickTriggersRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  pullDetails: z.custom<Pick<PullDetailsRepository, 'pullRequestFor'>>(),
  reevaluations: z.custom<ReviewPickReevaluationThrottle>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership' | 'ids'>>(),
  budget: z
    .custom<ReviewPickBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
  picking: z
    .custom<ReviewPicking>()
    .nullable()
    .describe('Null while there is no OpenAI key, so nothing can be picked.'),
});

/** What the composition root already holds for the picks. */
interface ReviewPicksWiring {
  database: Database;
  config: { reviewPicks: ReviewPickSettings | null };
  liveEvents: LiveEvents;
  feed: ReviewRequestFeed;
  identity: Pick<Identity, 'session'>;
  workspaces: Pick<WorkspaceRepository, 'membership' | 'ids'>;
  workspaceTimeZones: WorkspaceTimeZoneReader;
  workspaceSettings: Pick<WorkspaceSettings, 'effective'>;
}

/**
 * Read these lines: the pull request lines worth a person's attention, picked by a model
 * under a monthly budget of its own. `picking` judges and settles one pull request, the budget
 * stands in `budget`, and the spend behind it is pruned daily. `requests` starts a first run
 * when a person's review is first requested on a pull request, and does nothing without
 * `picking`; `workflows` runs picks again on request. `GET /review-picks/:pullId` reads a pull
 * request's picks with the budget, and `POST /review-picks/:pullId/re-evaluate` asks for them again.
 */
export class ReviewPicksModule implements HttpModule, WorkflowModule {
  readonly budget: ReviewPickBudget | null;
  readonly spend: ReviewPickSpendRepository;
  readonly pickSets: ReviewPickSetsRepository;
  readonly picking: ReviewPicking | null;
  readonly workflows: ReviewPickWorkflows;
  readonly requests: ReviewRequestWatch;
  readonly plugin: FastifyPluginAsyncZod;
  private readonly runs: DbosReviewPickWorkflows;
  private readonly retention: DbosReviewPickSpendRetention;

  constructor(input: z.input<typeof reviewPicksModulePropsSchema>) {
    const props = reviewPicksModulePropsSchema.parse(input);
    this.budget = props.budget;
    this.spend = props.spend;
    this.pickSets = props.pickSets;
    this.picking = props.picking;
    this.runs = new DbosReviewPickWorkflows({
      picking: props.picking,
      liveEvents: props.liveEvents,
      workspaces: props.workspaces,
    });
    this.workflows = this.runs;
    this.requests =
      props.picking === null
        ? new IgnoringReviewRequestWatch()
        : new ReviewPickRequests({
            triggers: props.triggers,
            workflows: this.runs,
            workspaces: props.workspaces,
          });
    this.retention = new DbosReviewPickSpendRetention({
      spend: props.spend,
      workspaces: props.workspaces,
      workspaceTimeZones: props.workspaceTimeZones,
    });
    const routes = new ReviewPicksRoutes({
      pickSets: props.pickSets,
      budget: props.budget,
      ownerTimeZone: props.ownerTimeZone,
      pullDetails: props.pullDetails,
      workflows: this.runs,
      throttle: props.reevaluations,
      identity: props.identity,
      workspaces: props.workspaces,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  async activate(): Promise<void> {
    await this.retention.activate();
    await this.runs.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
    this.runs.registerWorkflows();
  }

  /**
   * Wires the module from what the composition root already holds, and has `feed` report
   * review requests to it. Without settings there is no picker, budget or picking. The budget
   * meters each call at the picker's worst case.
   */
  static on(props: ReviewPicksWiring): ReviewPicksModule {
    const module = ReviewPicksModule.built(props);
    props.feed.watchReviewRequests(module.requests);
    return module;
  }

  private static built(props: ReviewPicksWiring): ReviewPicksModule {
    const { database, liveEvents } = props;
    const diffs = props.feed.pullDiffs;
    const triggers = new DrizzleReviewPickTriggersRepository({ database });
    const settings = props.config.reviewPicks;
    const spend = new DrizzleReviewPickSpendRepository({ database });
    const pickSets = new DrizzleReviewPickSetsRepository({ database });
    const ownerTimeZone = new DrizzleOwnerTimeZoneReader({ database });
    const routing = {
      pullDetails: new DrizzlePullDetailsRepository({ database }),
      reevaluations: new WindowReviewPickReevaluationThrottle(),
      identity: props.identity,
      workspaces: props.workspaces,
      workspaceTimeZones: props.workspaceTimeZones,
    };
    if (settings === null) {
      return new ReviewPicksModule({
        spend,
        pickSets,
        triggers,
        liveEvents,
        ownerTimeZone,
        ...routing,
        budget: null,
        picking: null,
      });
    }

    const picker = OpenAiReviewPicker.fromSettings(settings);
    const budget = new SpendReviewPickBudget({
      spend,
      timeZones: props.workspaceTimeZones,
      workspaceSettings: props.workspaceSettings,
      worstCaseMicroUsd: picker.worstCaseCostMicroUsd(),
    });
    return new ReviewPicksModule({
      spend,
      pickSets,
      triggers,
      liveEvents,
      ownerTimeZone,
      ...routing,
      budget,
      picking: new BudgetedReviewPicking({
        diffs,
        workspaces: props.workspaces,
        pickSets,
        spend,
        picker,
        budget,
        maxInputBytes: settings.maxInputBytes,
      }),
    });
  }
}
