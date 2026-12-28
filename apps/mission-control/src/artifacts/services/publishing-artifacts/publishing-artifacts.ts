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
import { ArtifactVersionEvents } from '#src/artifacts/definitions/artifact-version-events/artifact-version-events.ts';
import type {
  ArtifactVersionInput,
  Artifacts,
  RecordVersionResult,
  SettleVersionResult,
} from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const publishingArtifactsPropsSchema = z.object({
  artifacts: z.custom<Artifacts>(),
  liveEvents: z.custom<LiveEvents>(),
});

/** Artifacts that tell their workspace when a recorded version addresses comments, and when a version is accepted. Everything else is the wrapped artifacts' own. */
export class PublishingArtifacts implements Artifacts {
  private readonly artifacts: Artifacts;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishingArtifactsPropsSchema>) {
    const parsed = publishingArtifactsPropsSchema.parse(props);
    this.artifacts = parsed.artifacts;
    this.liveEvents = parsed.liveEvents;
  }

  async recordVersion(
    props: ArtifactVersionInput,
  ): Promise<RecordVersionResult> {
    const result = await this.artifacts.recordVersion(props);
    if (result.outcome !== 'recorded' || props.addresses.length === 0) {
      return result;
    }

    this.liveEvents.publish(
      ArtifactCommentEvents.changed({
        workspaceId: props.workspaceId,
        artifactId: props.artifactId,
      }),
    );
    return result;
  }

  find(props: { artifactId: string }): Promise<ArtifactRecord | null> {
    return this.artifacts.find(props);
  }

  findForPrincipal(props: {
    workspaceId: string;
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

  async markAccepted(props: {
    versionId: string;
  }): Promise<SettleVersionResult> {
    const result = await this.artifacts.markAccepted(props);
    if (result.outcome === 'settled') {
      this.liveEvents.publish(
        ArtifactVersionEvents.accepted({
          workspaceId: result.workspaceId,
          artifactId: result.version.artifactId,
        }),
      );
    }
    return result;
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
    workspaceId: string;
    principalId: string;
    limit: number;
  }): Promise<ArtifactStatusRecord[]> {
    return this.artifacts.undeliveredStatuses(props);
  }

  undeliveredStatusKeys(props: {
    workspaceId: string;
    principalId: string;
  }): Promise<ArtifactStatusKey[]> {
    return this.artifacts.undeliveredStatusKeys(props);
  }

  markStatusesDelivered(props: {
    workspaceId: string;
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
    workspaceId: string;
    principalId: string;
    artifactIds: string[];
    questionId: string;
  }): Promise<string[]> {
    return this.artifacts.linkQuestion(props);
  }
}
