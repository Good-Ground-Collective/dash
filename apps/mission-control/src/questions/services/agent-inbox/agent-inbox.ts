import { z } from 'zod';

import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { ArtifactCommentEnvelopes } from '#src/artifacts/services/artifact-comment-envelopes/artifact-comment-envelopes.ts';
import { ArtifactStatusEnvelopes } from '#src/artifacts/services/artifact-status-envelopes/artifact-status-envelopes.ts';
import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { webOriginSchema } from '#src/platform/definitions/config/web-address-schemas.ts';
import {
  type AgentInboxAckResult,
  type AgentInboxItem,
  agentInboxLimit,
} from '#src/questions/contracts/agent-inbox.ts';
import type { AgentAnswerHandoff } from '#src/questions/services/agent-answer-handoff/agent-answer-handoff.ts';

const principalAgentInboxPropsSchema = z.object({
  handoff: z.custom<AgentAnswerHandoff>(),
  artifacts:
    z.custom<
      Pick<
        Artifacts,
        | 'undeliveredStatuses'
        | 'undeliveredStatusKeys'
        | 'markStatusesDelivered'
      >
    >(),
  comments: z.custom<Pick<ArtifactComments, 'undelivered' | 'markDelivered'>>(),
  webOrigin: webOriginSchema.describe(
    "The web app's origin, which the link in an accepted verdict points at.",
  ),
});

export interface AgentInbox {
  /** What waits for the agent's inbox from this caller's principal, oldest first and at most 100: answers people gave in Dash, verdicts on artifact versions, and comments on artifacts. Nothing is marked, so an item that is not acknowledged comes back on the next fetch. The caller check is the mailbox's: an agent key may fetch only as its own name. */
  fetch(props: {
    caller: AgentCaller;
    reporterName: string;
  }): Promise<AgentInboxItem[]>;
  /** Marks the items among `ids` that wait for the caller's principal as delivered, and lists the rest as ignored. */
  acknowledge(props: {
    caller: AgentCaller;
    reporterName: string;
    ids: string[];
  }): Promise<AgentInboxAckResult>;
}

/** Hands a forwarder only what belongs to its own key's principal, whatever name it reports as, so two benches that share a `reporterName` never see each other's inbox. */
export class PrincipalAgentInbox implements AgentInbox {
  private readonly handoff: AgentAnswerHandoff;
  private readonly artifacts: Pick<
    Artifacts,
    'undeliveredStatuses' | 'undeliveredStatusKeys' | 'markStatusesDelivered'
  >;
  private readonly comments: Pick<
    ArtifactComments,
    'undelivered' | 'markDelivered'
  >;
  private readonly webOrigin: string;

  constructor(props: z.input<typeof principalAgentInboxPropsSchema>) {
    const parsed = principalAgentInboxPropsSchema.parse(props);
    this.handoff = parsed.handoff;
    this.artifacts = parsed.artifacts;
    this.comments = parsed.comments;
    this.webOrigin = parsed.webOrigin;
  }

  async fetch(props: {
    caller: AgentCaller;
    reporterName: string;
  }): Promise<AgentInboxItem[]> {
    AgentReporterGuard.check(props);
    const { principalId, workspaceId } = props.caller;

    const answers = await this.handoff.fetch(props);
    const statuses = await this.artifacts.undeliveredStatuses({
      workspaceId,
      principalId,
      limit: agentInboxLimit,
    });
    const comments = await this.comments.undelivered({
      workspaceId,
      principalId,
      limit: agentInboxLimit,
    });

    const items: AgentInboxItem[] = [
      ...answers.map((envelope) => ({
        sessionId: envelope.payload.sessionId,
        fileName: `${envelope.payload.questionId}.answer.json`,
        envelope,
      })),
      ...statuses.map((record) => ({
        sessionId: record.sessionId,
        fileName: ArtifactStatusEnvelopes.fileNameOf(record),
        envelope: ArtifactStatusEnvelopes.of(record, this.webOrigin),
      })),
      ...comments.map((delivery) => ({
        sessionId: delivery.sessionId,
        fileName: ArtifactCommentEnvelopes.fileNameOf(delivery.comment),
        envelope: ArtifactCommentEnvelopes.of(delivery),
      })),
    ];
    return items
      .sort(
        (left, right) =>
          Date.parse(left.envelope.emittedAt) -
            Date.parse(right.envelope.emittedAt) ||
          left.fileName.localeCompare(right.fileName),
      )
      .slice(0, agentInboxLimit);
  }

  async acknowledge(props: {
    caller: AgentCaller;
    reporterName: string;
    ids: string[];
  }): Promise<AgentInboxAckResult> {
    AgentReporterGuard.check(props);
    const { principalId, workspaceId } = props.caller;
    const ids = [...new Set(props.ids)];

    const answers = await this.handoff.acknowledge({
      caller: props.caller,
      reporterName: props.reporterName,
      questionIds: ids,
    });
    const waitingStatuses = await this.artifacts.undeliveredStatusKeys({
      workspaceId,
      principalId,
    });
    const namedStatuses = waitingStatuses.filter((key) =>
      ids.includes(ArtifactStatusEnvelopes.idOf(key)),
    );
    const deliveredVersions = new Set(
      await this.artifacts.markStatusesDelivered({
        workspaceId,
        principalId,
        versionIds: namedStatuses.map(({ versionId }) => versionId),
      }),
    );
    const deliveredComments = await this.comments.markDelivered({
      workspaceId,
      principalId,
      commentIds: ids,
    });

    const delivered = new Set([
      ...answers.delivered,
      ...deliveredComments,
      ...namedStatuses
        .filter(({ versionId }) => deliveredVersions.has(versionId))
        .map((record) => ArtifactStatusEnvelopes.idOf(record)),
    ]);
    return {
      delivered: ids.filter((id) => delivered.has(id)),
      ignoredIds: ids.filter((id) => !delivered.has(id)),
    };
  }
}
