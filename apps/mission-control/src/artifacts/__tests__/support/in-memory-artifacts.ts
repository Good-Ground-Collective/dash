import type {
  ArtifactHistory,
  ArtifactProblem,
  ArtifactRecord,
  ArtifactStatusKey,
  ArtifactStatusRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactRenders } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import type {
  ArtifactVersionInput,
  Artifacts,
  RecordVersionResult,
  SettleVersionResult,
} from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { ArtifactMoves } from '#src/artifacts/__tests__/support/artifact-moves.ts';

/** Artifacts and their versions held in memory, with the same rules as the Postgres repository. */
export class InMemoryArtifacts implements Artifacts {
  private readonly artifacts = new Map<string, ArtifactRecord>();
  private readonly versionRecords: ArtifactVersionRecord[] = [];
  private readonly questions = new Set<string>();
  private readonly deliveredStatuses = new Set<string>();
  private readonly recordedListeners: ((
    version: ArtifactVersionRecord,
  ) => void)[] = [];

  private renderSource: Pick<ArtifactRenders, 'forVersion'> | null = null;

  /** Reads the renders that histories carry from `source`, as the Postgres repository reads them from the same database. */
  readRendersFrom(source: Pick<ArtifactRenders, 'forVersion'>): void {
    this.renderSource = source;
  }

  /** Calls `listener` with each version once it is recorded, as the Postgres repository addresses comments in the same transaction. */
  afterRecorded(listener: (version: ArtifactVersionRecord) => void): void {
    this.recordedListeners.push(listener);
  }

  /** Makes a question exist, as an `agent_question` row does for the Postgres repository. */
  knowQuestion(questionId: string): void {
    this.questions.add(questionId);
  }

  /** Whether a version with this envelope id is recorded. */
  hasVersion(versionId: string): boolean {
    return this.versionRecords.some((version) => version.id === versionId);
  }

  async recordVersion(
    props: ArtifactVersionInput,
  ): Promise<RecordVersionResult> {
    const recorded = this.versionRecords.find(
      (version) => version.id === props.versionId,
    );
    if (recorded !== undefined) {
      return this.duplicate(props, recorded);
    }
    const existing = this.artifacts.get(props.artifactId);
    if (existing !== undefined && existing.principalId !== props.principalId) {
      return { outcome: 'foreignArtifact' };
    }
    const slotTaken = this.versionRecords.some(
      (version) =>
        version.artifactId === props.artifactId &&
        version.version === props.version,
    );
    if (slotTaken) {
      return { outcome: 'conflict' };
    }

    const movesQuestion =
      existing === undefined || props.version > existing.latestVersion;
    if (
      movesQuestion &&
      props.questionId !== null &&
      !this.questions.has(props.questionId)
    ) {
      return { outcome: 'unknownQuestion' };
    }

    const now = new Date();
    const artifact = ArtifactMoves.of(props, existing, now);
    this.artifacts.set(artifact.id, artifact);
    const version: ArtifactVersionRecord = {
      id: props.versionId,
      artifactId: props.artifactId,
      version: props.version,
      title: props.title,
      kind: props.kind,
      widths: props.widths,
      variants: props.variants,
      addresses: props.addresses,
      status: 'pending',
      problems: null,
      createdAt: now,
    };
    this.versionRecords.push(version);
    for (const listener of this.recordedListeners) {
      listener(version);
    }
    return { outcome: 'recorded', artifact, version };
  }

  async find(props: { artifactId: string }): Promise<ArtifactRecord | null> {
    return this.artifacts.get(props.artifactId) ?? null;
  }

  async findForPrincipal(props: {
    principalId: string;
    artifactId: string;
  }): Promise<ArtifactRecord | null> {
    const artifact = this.artifacts.get(props.artifactId);
    return artifact?.principalId === props.principalId ? artifact : null;
  }

  async findVersion(props: { versionId: string }): Promise<{
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  } | null> {
    const version = this.versionRecords.find(
      ({ id }) => id === props.versionId,
    );
    const artifact =
      version === undefined
        ? undefined
        : this.artifacts.get(version.artifactId);
    return version === undefined || artifact === undefined
      ? null
      : { artifact, version };
  }

  async latest(props: {
    artifactId: string;
  }): Promise<ArtifactVersionRecord | null> {
    const versions = await this.versions(props);
    return versions.at(-1) ?? null;
  }

  async versions(props: {
    artifactId: string;
  }): Promise<ArtifactVersionRecord[]> {
    return this.versionRecords
      .filter((version) => version.artifactId === props.artifactId)
      .sort((left, right) => left.version - right.version);
  }

  async markAccepted(props: {
    versionId: string;
  }): Promise<SettleVersionResult> {
    return this.settle(props.versionId, { status: 'accepted', problems: null });
  }

  async markRejected(props: {
    versionId: string;
    problems: ArtifactProblem[];
  }): Promise<SettleVersionResult> {
    return this.settle(props.versionId, {
      status: 'rejected',
      problems: props.problems,
    });
  }

  async undeliveredStatuses(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactStatusRecord[]> {
    return this.versionRecords
      .filter((version) => this.awaitsDelivery(version, props.principalId))
      .sort(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left.id.localeCompare(right.id),
      )
      .slice(0, props.limit)
      .flatMap((version) => {
        const artifact = this.artifacts.get(version.artifactId);
        return version.status === 'pending' || artifact === undefined
          ? []
          : [
              {
                versionId: version.id,
                artifactId: version.artifactId,
                sessionId: artifact.sessionId,
                version: version.version,
                state: version.status,
                problems: version.problems ?? [],
                reportedAt: version.createdAt,
              },
            ];
      });
  }

  async undeliveredStatusKeys(props: {
    principalId: string;
  }): Promise<ArtifactStatusKey[]> {
    const waiting = await this.undeliveredStatuses({
      ...props,
      limit: Number.MAX_SAFE_INTEGER,
    });
    return waiting.map(({ versionId, state }) => ({ versionId, state }));
  }

  async markStatusesDelivered(props: {
    principalId: string;
    versionIds: string[];
  }): Promise<string[]> {
    const delivered = this.versionRecords
      .filter(
        (version) =>
          props.versionIds.includes(version.id) &&
          this.awaitsDelivery(version, props.principalId),
      )
      .map((version) => version.id);
    for (const id of delivered) {
      this.deliveredStatuses.add(id);
    }
    return delivered;
  }

  async forQuestion(props: { questionId: string }): Promise<ArtifactRecord[]> {
    return [...this.artifacts.values()]
      .filter((artifact) => artifact.questionId === props.questionId)
      .sort(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left.id.localeCompare(right.id),
      );
  }

  async historiesForQuestions(props: {
    questionIds: string[];
  }): Promise<ArtifactHistory[]> {
    const artifacts = [...this.artifacts.values()]
      .filter(
        (artifact) =>
          artifact.questionId !== null &&
          props.questionIds.includes(artifact.questionId),
      )
      .sort(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left.id.localeCompare(right.id),
      );
    return Promise.all(
      artifacts.map(async (artifact) => {
        const versions = await this.versions({ artifactId: artifact.id });
        const source = this.renderSource;
        const renders =
          source === null
            ? []
            : await Promise.all(
                versions.map(({ id }) => source.forVersion({ versionId: id })),
              );
        return { artifact, versions, renders: renders.flat() };
      }),
    );
  }

  async linkQuestion(props: {
    principalId: string;
    artifactIds: string[];
    questionId: string;
  }): Promise<string[]> {
    const linked: string[] = [];
    for (const artifactId of props.artifactIds) {
      const artifact = this.artifacts.get(artifactId);
      if (
        artifact?.principalId === props.principalId &&
        (artifact.questionId === null ||
          artifact.questionId === props.questionId)
      ) {
        this.artifacts.set(artifactId, {
          ...artifact,
          questionId: props.questionId,
        });
        linked.push(artifactId);
      }
    }
    return linked;
  }

  private awaitsDelivery(
    version: ArtifactVersionRecord,
    principalId: string,
  ): boolean {
    return (
      version.status !== 'pending' &&
      !this.deliveredStatuses.has(version.id) &&
      this.artifacts.get(version.artifactId)?.principalId === principalId
    );
  }

  private duplicate(
    props: ArtifactVersionInput,
    recorded: ArtifactVersionRecord,
  ): RecordVersionResult {
    if (
      recorded.artifactId !== props.artifactId ||
      recorded.version !== props.version
    ) {
      return { outcome: 'conflict' };
    }
    const owner = this.artifacts.get(recorded.artifactId);
    if (owner?.principalId !== props.principalId) {
      return { outcome: 'foreignArtifact' };
    }
    return { outcome: 'duplicate', artifact: owner, version: recorded };
  }

  private settle(
    versionId: string,
    set: Pick<ArtifactVersionRecord, 'status' | 'problems'>,
  ): SettleVersionResult {
    const index = this.versionRecords.findIndex(
      (version) => version.id === versionId,
    );
    const existing = this.versionRecords[index];
    if (existing === undefined) {
      return { outcome: 'notFound' };
    }
    if (existing.status !== 'pending') {
      return { outcome: 'alreadySettled', version: existing };
    }
    const version = { ...existing, ...set };
    this.versionRecords[index] = version;
    return { outcome: 'settled', version };
  }
}
