import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';

export interface ArtifactVerdicts {
  /** Told once a version has been checked and settled as accepted or rejected, so whatever waits on the artifact can go on. The artifact's question is read afresh, since it may have been linked while the version was checked. `redelivery` marks a retry for a version already settled, which must not announce what the first delivery did. */
  settled(props: {
    principalId: string;
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
    redelivery?: boolean;
  }): Promise<void>;
}
