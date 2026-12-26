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
import { InMemoryArtifactStatusDeliveries } from '#src/artifacts/__tests__/support/deliveries/in-memory-artifact-status-deliveries.ts';
import { InMemoryArtifactQuestionLinks } from '#src/artifacts/__tests__/support/links/in-memory-artifact-question-links.ts';
import { ArtifactOrder } from '#src/artifacts/__tests__/support/ordering/artifact-order.ts';
import { InMemoryArtifactWorkspaces } from '#src/artifacts/__tests__/support/workspaces/in-memory-artifact-workspaces.ts';
import { ArtifactMoves } from '#src/artifacts/__tests__/support/artifact-moves.ts';

/** Artifacts and their versions held in memory, with the same rules as the Postgres repository. */
export class InMemoryArtifacts implements Artifacts {
  readonly links = new InMemoryArtifactQuestionLinks();
  readonly workspaces = new InMemoryArtifactWorkspaces();
  private readonly artifacts = new Map<string, ArtifactRecord>();
  private readonly versionRecords: ArtifactVersionRecord[] = [];
  private readonly statusDeliveries = new InMemoryArtifactStatusDeliveries({
    artifacts: this.artifacts,
    versions: this.versionRecords,
  });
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

  all(): ArtifactRecord[] {
    return [...this.artifacts.values()];
  }

  /** The recorded versions still pending, in the order they were recorded. */
  pendingVersions(): ArtifactVersionRecord[] {
    return this.versionRecords.filter(({ status }) => status === 'pending');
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

    const now = new Date();
    const artifact = ArtifactMoves.of(props, existing, now);
    this.artifacts.set(artifact.id, artifact);
    this.workspaces.keepFirst(artifact.id, props.workspaceId);
    const version: ArtifactVersionRecord = {
      id: props.versionId,
      artifactId: props.artifactId,
      version: props.version,
      title: props.title,
      kind: props.kind,
      links: props.links,
      audience: props.audience,
      widths: props.widths,
      variants: props.variants,
      addresses: props.addresses,
      status: 'pending',
      problems: null,
      verdictDeliveredAt: null,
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
    return (await this.versions(props)).at(-1) ?? null;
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

  /** Sets the time the version was recorded. */
  stampVersion(versionId: string, at: Date): void {
    const existing = this.versionRecords.find(({ id }) => id === versionId);
    if (existing !== undefined) {
      this.replace(existing, { createdAt: at });
    }
  }

  async markVerdictDelivered(props: { versionId: string }): Promise<boolean> {
    const existing = this.versionRecords.find(
      ({ id }) => id === props.versionId,
    );
    if (
      existing === undefined ||
      existing.status === 'pending' ||
      existing.verdictDeliveredAt !== null
    ) {
      return false;
    }
    this.replace(existing, { verdictDeliveredAt: new Date() });
    return true;
  }

  async undeliveredVerdicts(props: {
    limit: number;
  }): Promise<{ artifact: ArtifactRecord; version: ArtifactVersionRecord }[]> {
    return this.versionRecords
      .filter(
        (version) =>
          version.status !== 'pending' && version.verdictDeliveredAt === null,
      )
      .sort(ArtifactOrder.oldestFirst)
      .slice(0, props.limit)
      .flatMap((version) => {
        const artifact = this.artifacts.get(version.artifactId);
        return artifact === undefined ? [] : [{ artifact, version }];
      });
  }

  async undeliveredStatuses(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactStatusRecord[]> {
    return this.statusDeliveries.waiting(props);
  }

  async undeliveredStatusKeys(props: {
    principalId: string;
  }): Promise<ArtifactStatusKey[]> {
    return this.statusDeliveries
      .waiting({ ...props, limit: Number.MAX_SAFE_INTEGER })
      .map(({ versionId, state }) => ({ versionId, state }));
  }

  async markStatusesDelivered(props: {
    principalId: string;
    versionIds: string[];
  }): Promise<string[]> {
    return this.statusDeliveries.markDelivered(props);
  }

  async forQuestion(props: { questionId: string }): Promise<ArtifactRecord[]> {
    return [...this.artifacts.values()]
      .filter((artifact) =>
        this.links.questionIdsOf(artifact.id).includes(props.questionId),
      )
      .sort(ArtifactOrder.oldestFirst);
  }

  async questionIdsOf(props: { artifactId: string }): Promise<string[]> {
    return this.links.questionIdsOf(props.artifactId);
  }

  async historiesForQuestions(
    props: Parameters<Artifacts['historiesForQuestions']>[0],
  ): Promise<ArtifactHistory[]> {
    const artifacts = this.all()
      .filter(
        (artifact) =>
          this.workspaces.of(artifact.id) === props.workspaceId &&
          this.links.anyOf(artifact.id, props.questionIds),
      )
      .sort(ArtifactOrder.oldestFirst);
    return this.historiesOf(artifacts, props.questionIds);
  }

  /** Each artifact with its versions and renders, and the questions it is attached to, oldest link first: only those among `questionIds` when given. */
  historiesOf(
    artifacts: ArtifactRecord[],
    questionIds?: readonly string[],
  ): Promise<ArtifactHistory[]> {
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
        return {
          artifact,
          questionIds: this.links
            .questionIdsOf(artifact.id)
            .filter((id) => questionIds?.includes(id) ?? true),
          versions,
          renders: renders.flat(),
        };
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
      if (artifact?.principalId === props.principalId) {
        this.links.link(artifactId, props.questionId);
        linked.push(artifactId);
      }
    }
    return linked;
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
    const existing = this.versionRecords.find(({ id }) => id === versionId);
    if (existing === undefined) {
      return { outcome: 'notFound' };
    }
    if (existing.status !== 'pending') {
      return { outcome: 'alreadySettled', version: existing };
    }
    return { outcome: 'settled', version: this.replace(existing, set) };
  }

  private replace(
    existing: ArtifactVersionRecord,
    set: Partial<ArtifactVersionRecord>,
  ): ArtifactVersionRecord {
    const version = { ...existing, ...set };
    this.versionRecords[this.versionRecords.indexOf(existing)] = version;
    return version;
  }
}
