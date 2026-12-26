import { z } from 'zod';

import type {
  ArtifactHistory,
  ArtifactProblem,
  ArtifactRecord,
  ArtifactStatusKey,
  ArtifactStatusRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactCommentEvents } from '#src/artifacts/definitions/artifact-comment-events/artifact-comment-events.ts';
import type {
  ArtifactVersionInput,
  Artifacts,
  RecordVersionResult,
  SettleVersionResult,
} from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const publishingArtifactsPropsSchema = z.object({
  artifacts: z.custom<Artifacts>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

/** Artifacts that tell the owner their comments changed when a recorded version addresses some. Everything else is the wrapped artifacts' own. */
export class PublishingArtifacts implements Artifacts {
  private readonly artifacts: Artifacts;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishingArtifactsPropsSchema>) {
    const parsed = publishingArtifactsPropsSchema.parse(props);
    this.artifacts = parsed.artifacts;
    this.principals = parsed.principals;
    this.liveEvents = parsed.liveEvents;
  }

  async recordVersion(
    props: ArtifactVersionInput,
  ): Promise<RecordVersionResult> {
    const result = await this.artifacts.recordVersion(props);
    if (result.outcome !== 'recorded' || props.addresses.length === 0) {
      return result;
    }

    const principal = await this.principals.find({ id: props.principalId });
    if (principal?.ownerUserId !== undefined) {
      this.liveEvents.publish(
        ArtifactCommentEvents.changed({
          userId: principal.ownerUserId,
          artifactId: props.artifactId,
        }),
      );
    }
    return result;
  }

  find(props: { artifactId: string }): Promise<ArtifactRecord | null> {
    return this.artifacts.find(props);
  }

  findForPrincipal(props: {
    principalId: string;
    artifactId: string;
  }): Promise<ArtifactRecord | null> {
    return this.artifacts.findForPrincipal(props);
  }

  findVersion(props: { versionId: string }): Promise<{
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  } | null> {
    return this.artifacts.findVersion(props);
  }

  latest(props: { artifactId: string }): Promise<ArtifactVersionRecord | null> {
    return this.artifacts.latest(props);
  }

  versions(props: { artifactId: string }): Promise<ArtifactVersionRecord[]> {
    return this.artifacts.versions(props);
  }

  markAccepted(props: { versionId: string }): Promise<SettleVersionResult> {
    return this.artifacts.markAccepted(props);
  }

  markRejected(props: {
    versionId: string;
    problems: ArtifactProblem[];
  }): Promise<SettleVersionResult> {
    return this.artifacts.markRejected(props);
  }

  markVerdictDelivered(props: { versionId: string }): Promise<boolean> {
    return this.artifacts.markVerdictDelivered(props);
  }

  undeliveredVerdicts(props: {
    limit: number;
  }): Promise<{ artifact: ArtifactRecord; version: ArtifactVersionRecord }[]> {
    return this.artifacts.undeliveredVerdicts(props);
  }

  undeliveredStatuses(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactStatusRecord[]> {
    return this.artifacts.undeliveredStatuses(props);
  }

  undeliveredStatusKeys(props: {
    principalId: string;
  }): Promise<ArtifactStatusKey[]> {
    return this.artifacts.undeliveredStatusKeys(props);
  }

  markStatusesDelivered(props: {
    principalId: string;
    versionIds: string[];
  }): Promise<string[]> {
    return this.artifacts.markStatusesDelivered(props);
  }

  forQuestion(props: { questionId: string }): Promise<ArtifactRecord[]> {
    return this.artifacts.forQuestion(props);
  }

  questionIdsOf(props: { artifactId: string }): Promise<string[]> {
    return this.artifacts.questionIdsOf(props);
  }

  historiesForQuestions(props: {
    questionIds: string[];
    workspaceId: string;
  }): Promise<ArtifactHistory[]> {
    return this.artifacts.historiesForQuestions(props);
  }

  linkQuestion(props: {
    principalId: string;
    artifactIds: string[];
    questionId: string;
  }): Promise<string[]> {
    return this.artifacts.linkQuestion(props);
  }
}
