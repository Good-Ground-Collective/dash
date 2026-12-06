import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';

/** The verdicts a queue told, each with whether it was told as a retry, which can be made to fail the next few times it is told. */
export class RecordingVerdicts implements ArtifactVerdicts {
  readonly told: {
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
    redelivery: boolean;
  }[] = [];

  failTimes = 0;

  async settled(props: {
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
    redelivery?: boolean;
  }): Promise<void> {
    if (this.failTimes > 0) {
      this.failTimes -= 1;
      throw new Error('The verdicts are unavailable');
    }
    this.told.push({
      artifact: props.artifact,
      version: props.version,
      redelivery: props.redelivery === true,
    });
  }
}
