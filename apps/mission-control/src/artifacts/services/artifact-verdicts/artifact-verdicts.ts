import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';

export interface ArtifactVerdicts {
  /** Told once a version has been checked and settled as accepted or rejected, so whatever waits on the artifact can go on. */
  settled(props: {
    principalId: string;
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  }): Promise<void>;
}
