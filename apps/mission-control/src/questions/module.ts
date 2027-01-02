import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  PublishingNeedsYouArtifactAttention,
  type NeedsYouArtifactAttention,
} from '#src/agents/services/needs-you-artifact-attention/needs-you-artifact-attention.ts';
import type { AgentReportsModule } from '#src/agent-reports/module.ts';
import type { ArtifactsModule } from '#src/artifacts/module.ts';
import type { ArtifactObjects } from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';
import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { StoredArtifactIntake } from '#src/artifacts/services/artifact-intake/artifact-intake.ts';
import {
  type ArtifactRenderPlanning,
  StoredArtifactRenderPlanning,
} from '#src/artifacts/services/artifact-render-planning/artifact-render-planning.ts';
import { FanOutArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/fan-out-artifact-verdicts.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';
import { SharpImageThumbnails } from '#src/artifacts/services/image-thumbnails/sharp-image-thumbnails.ts';
import { ObjectThumbnailStore } from '#src/artifacts/services/thumbnail-store/object-thumbnail-store.ts';
import { StaticArtifactValidation } from '#src/artifacts/services/artifact-validation/artifact-validation.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { AgentItemFinder } from '#src/agents/repositories/needs-you-items/needs-you-item-lookup.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import {
  DrizzlePersonNames,
  type PersonNames,
} from '#src/auth/repositories/person-names/person-names.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { MemoryModule } from '#src/memory/module.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { webOriginSchema } from '#src/platform/definitions/config/web-address-schemas.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { InboxRoutes } from '#src/questions/exposures/inbox-routes/inbox-routes.ts';
import { MailboxRoutes } from '#src/questions/exposures/mailbox-routes/mailbox-routes.ts';
import { PersonQuestionRoutes } from '#src/questions/exposures/person-question-routes/person-question-routes.ts';
import {
  type AgentQuestionIntakeRepository,
  DrizzleAgentQuestionIntakeRepository,
} from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import {
  type AgentQuestionClosingRepository,
  DrizzleAgentQuestionClosingRepository,
} from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';
import {
  type AgentQuestionSettlementRepository,
  DrizzleAgentQuestionSettlementRepository,
} from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import {
  type AgentQuestionLinkRepository,
  DrizzleAgentQuestionLinkRepository,
} from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/drizzle-agent-question-repository.ts';
import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';
import type { AgentAnswerHandoff } from '#src/questions/services/agent-answer-handoff/agent-answer-handoff.ts';
import { PrincipalAgentInbox } from '#src/questions/services/agent-inbox/agent-inbox.ts';
import { PrincipalAgentAnswerHandoff } from '#src/questions/services/agent-answer-handoff/agent-answer-handoff.ts';
import { PublishingAgentQuestionIngest } from '#src/questions/services/agent-question-ingest/agent-question-ingest.ts';
import { LiveQuestionAnnouncements } from '#src/questions/services/question-announcements/question-announcements.ts';
import { PublishingQuestionArtifactGate } from '#src/questions/services/question-artifact-gate/question-artifact-gate.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const questionsModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  intake: z.custom<AgentQuestionIntakeRepository>(),
  closing: z.custom<AgentQuestionClosingRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  questions:
    z.custom<
      Pick<
        AgentQuestionRepository,
        | 'answer'
        | 'claimAnswered'
        | 'markDelivered'
        | 'listOpenForNeedsYouItem'
        | 'findForPrincipal'
        | 'findInWorkspace'
        | 'closeUnanswered'
      >
    >(),
  links: z.custom<Pick<AgentQuestionLinkRepository, 'findLinked'>>(),
  items: z.custom<Pick<AgentItemFinder, 'findAgentItem'>>(),
  people: z.custom<PersonNames>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  starters: z.custom<SessionStarters>(),
  settlement: z.custom<AgentQuestionSettlementRepository>(),
  memory: z.custom<Pick<MemoryModule, 'notes' | 'decisions'>>(),
  agentReports: z.custom<Pick<AgentReportsModule, 'intake'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  artifacts: z.custom<Artifacts>(),
  artifactComments:
    z.custom<
      Pick<ArtifactComments, 'openCounts' | 'undelivered' | 'markDelivered'>
    >(),
  artifactObjects: z.custom<ArtifactObjects>(),
  artifactAttention: z.custom<NeedsYouArtifactAttention>(),
  artifactPlanning: z.custom<ArtifactRenderPlanning>(),
  thumbnailOrigin: z
    .url()
    .nullable()
    .describe(
      'The origin thumbnails are served from, for the thumbnail URLs a question carries. Null while artifact storage is not configured.',
    ),
  artifactStore: z
    .custom<ObjectStore>()
    .nullable()
    .describe(
      'Where uploaded artifact content is read from. Null while artifact storage is not configured.',
    ),
  webOrigin: webOriginSchema.describe(
    "The web app's origin, which the link in an accepted artifact verdict points at.",
  ),
});

/** What the composition root hands the questions module. */
export interface QuestionsModuleSources {
  database: Database;
  auth: Pick<AuthModule, 'agentAuthentication' | 'identity'>;
  liveEvents: LiveEvents;
  artifacts: Pick<
    ArtifactsModule,
    'artifacts' | 'comments' | 'objects' | 'renders' | 'store' | 'origin'
  >;
  webOrigin: string;
  memory: Pick<MemoryModule, 'notes' | 'decisions'>;
  agentReports: Pick<AgentReportsModule, 'intake'>;
  workspaces: Pick<WorkspaceRepository, 'membership'>;
  starters: SessionStarters;
}

/**
 * Questions agents ask people: `POST /api/agents/:reporterName/mailbox` takes the `agent.question`
 * messages a forwarder carries from an agent's mailbox, stores each, and attaches it to the
 * session's Needs you item, which `GET /api/needs-you` lists with every open question as `asks`.
 * It takes the `agent.artifact` messages an agent sends too, checks each version, and holds a
 * question that names artifacts back from Needs you until all of them are accepted and rendered,
 * so the first announcement already carries their thumbnails. The same route takes the `agent.answer` an agent sends when it got its answer in the terminal or
 * withdrew the question, and closes the question and its item. A session that ends or is lost
 * cancels its open questions. `POST /api/needs-you/:id/answer` lets any member of the agent's workspace answer it, though a permission ask only its agent's owner or whoever started the work, and `GET /api/needs-you/:id/question` lets them read one question in any state,
 * and the same forwarder key fetches the answer from `GET /api/agents/:reporterName/mailbox/answers`
 * and acknowledges it at `POST /api/agents/:reporterName/mailbox/answers/ack`. The same key also fetches
 * everything waiting for its agents, answers, `artifact.status` verdicts and `artifact.comment` comments, from
 * `GET /api/agents/:reporterName/inbox` and acknowledges it at `POST /api/agents/:reporterName/inbox/ack`.
 * Mission notes sent through the same route go to the memory module's note intake, and `agent.report` messages to the agent reports module's. A version of an artifact accepted for the owner, with no question attached to the artifact, opens a quiet Needs you card, and a question that names the artifact closes it.
 */
export class QuestionsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly artifactVerdicts: ArtifactVerdicts;

  constructor(input: z.input<typeof questionsModulePropsSchema>) {
    const props = questionsModulePropsSchema.parse(input);
    const announcements = new LiveQuestionAnnouncements({
      liveEvents: props.liveEvents,
      principals: props.principals,
      questions: props.questions,
      artifacts: props.artifacts,
      comments: props.artifactComments,
      thumbnailOrigin: props.thumbnailOrigin,
    });
    const artifactGate = new PublishingQuestionArtifactGate({
      artifacts: props.artifacts,
      questions: props.questions,
      intake: props.intake,
      items: props.items,
      principals: props.principals,
      announcements,
      cards: props.artifactAttention,
    });
    this.artifactVerdicts = new FanOutArtifactVerdicts({
      listeners: [artifactGate, props.artifactAttention],
    });
    const handoff = new PrincipalAgentAnswerHandoff({
      questions: props.questions,
    });
    const routes = new MailboxRoutes({
      authentication: props.authentication,
      ingest: new PublishingAgentQuestionIngest({
        intake: props.intake,
        closing: props.closing,
        announcements,
        artifactGate,
        notes: props.memory.notes,
        reports: props.agentReports.intake,
        principals: props.principals,
        decisions: props.memory.decisions,
        artifactIntake: QuestionsModule.artifactIntake({
          props,
          verdicts: this.artifactVerdicts,
        }),
      }),
      handoff,
    });
    const personRoutes = new PersonQuestionRoutes({
      ...props,
      decisions: props.memory.decisions,
    });
    this.plugin = async (app) => {
      routes.register(app);
      QuestionsModule.inboxRoutes({ props, handoff }).register(app);
      personRoutes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Questions are stored in `database`, and the Needs you items that ask for them are opened through repositories of their own on it. The artifacts questions name are read and checked through `artifacts`. An accepted artifact's verdict links to its page under `webOrigin`. */
  static on(props: QuestionsModuleSources): QuestionsModule {
    const { database } = props;
    const questions = new DrizzleAgentQuestionRepository({ database });
    const items = new DrizzleNeedsYouItemRepository({ database });
    const questionItems = new DrizzleNeedsYouItemQuestions();
    const links = new DrizzleAgentQuestionLinkRepository({ database });
    const principals = new DrizzleServicePrincipalRepository({ database });
    return new QuestionsModule({
      authentication: props.auth.agentAuthentication,
      intake: new DrizzleAgentQuestionIntakeRepository({
        database,
        questions,
        items,
        questionItems,
      }),
      closing: new DrizzleAgentQuestionClosingRepository({
        database,
        questions,
        links,
        items,
        questionItems,
      }),
      questions,
      links,
      items,
      people: new DrizzlePersonNames({ database }),
      workspaces: props.workspaces,
      starters: props.starters,
      settlement: new DrizzleAgentQuestionSettlementRepository({
        database,
        questions: links,
        items,
        questionItems,
      }),
      memory: props.memory,
      agentReports: props.agentReports,
      identity: props.auth.identity,
      liveEvents: props.liveEvents,
      principals,
      artifacts: props.artifacts.artifacts,
      artifactComments: props.artifacts.comments,
      artifactObjects: props.artifacts.objects,
      artifactAttention: QuestionsModule.attentionOn({ props, principals }),
      artifactPlanning: QuestionsModule.planningOver(props.artifacts),
      thumbnailOrigin: props.artifacts.origin,
      artifactStore: props.artifacts.store,
      webOrigin: props.webOrigin,
    });
  }

  private static attentionOn(args: {
    props: QuestionsModuleSources;
    principals: ServicePrincipalRepository;
  }): NeedsYouArtifactAttention {
    const { props, principals } = args;
    return PublishingNeedsYouArtifactAttention.on({
      database: props.database,
      artifacts: props.artifacts.artifacts,
      principals,
      liveEvents: props.liveEvents,
      thumbnailOrigin: props.artifacts.origin,
    });
  }

  private static artifactIntake(args: {
    props: z.output<typeof questionsModulePropsSchema>;
    verdicts: ArtifactVerdicts;
  }): StoredArtifactIntake {
    const { props } = args;
    return new StoredArtifactIntake({
      objects: props.artifactObjects,
      artifacts: props.artifacts,
      store: props.artifactStore,
      validation: new StaticArtifactValidation(),
      planning: props.artifactPlanning,
      verdicts: args.verdicts,
    });
  }

  private static planningOver(
    artifacts: Pick<ArtifactsModule, 'renders' | 'store'>,
  ): ArtifactRenderPlanning {
    const { store } = artifacts;
    return new StoredArtifactRenderPlanning({
      renders: artifacts.renders,
      images: new SharpImageThumbnails(),
      storage:
        store === null
          ? null
          : { store, thumbnails: new ObjectThumbnailStore({ store }) },
    });
  }

  private static inboxRoutes(input: {
    props: z.output<typeof questionsModulePropsSchema>;
    handoff: AgentAnswerHandoff;
  }): InboxRoutes {
    return new InboxRoutes({
      authentication: input.props.authentication,
      inbox: new PrincipalAgentInbox({
        handoff: input.handoff,
        artifacts: input.props.artifacts,
        comments: input.props.artifactComments,
        webOrigin: input.props.webOrigin,
      }),
    });
  }
}
