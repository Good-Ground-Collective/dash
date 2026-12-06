import { z } from 'zod';

import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactRenders } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { ArtifactRenderFindings } from '#src/artifacts/services/artifact-render-findings/artifact-render-findings.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';

const storedArtifactRenderSettlingPropsSchema = z.object({
  artifacts: z.custom<Artifacts>(),
  renders: z.custom<ArtifactRenders>(),
  verdicts: z.custom<ArtifactVerdicts>(),
});

export interface ArtifactRenderSettling {
  /** Settles the version once every render it needs has ended: accepted when each is `ok` and overflows by no more than a pixel, rejected with the problems otherwise, and then tells the verdicts. A version still waiting on a render is left alone. One already settled whose verdict never reached the verdicts, because telling them failed, is told again, so asking again is safe and a verdict is told once it has reached them. */
  settle(props: { versionId: string }): Promise<void>;
  /** Tells the verdicts every settled version whose verdict has not reached them yet, oldest first and at most `limit`, and answers how many it told. A version that cannot be told is left for the next call, and an `AggregateError` of the failures is thrown once the rest have been tried. */
  redeliver(props: { limit: number }): Promise<number>;
}

/** Settles versions from their renders and tells whatever waits on the artifact. */
export class StoredArtifactRenderSettling implements ArtifactRenderSettling {
  private readonly artifacts: Artifacts;
  private readonly renders: ArtifactRenders;
  private readonly verdicts: ArtifactVerdicts;

  constructor(props: z.input<typeof storedArtifactRenderSettlingPropsSchema>) {
    const parsed = storedArtifactRenderSettlingPropsSchema.parse(props);
    this.artifacts = parsed.artifacts;
    this.renders = parsed.renders;
    this.verdicts = parsed.verdicts;
  }

  async settle(props: { versionId: string }): Promise<void> {
    const found = await this.artifacts.findVersion(props);
    if (found === null) {
      return;
    }
    if (found.version.status !== 'pending') {
      if (found.version.verdictDeliveredAt === null) {
        await this.deliver({ ...found, redelivery: true });
      }
      return;
    }

    const problems = ArtifactRenderFindings.problemsOf({
      version: found.version,
      renders: await this.renders.forVersion(props),
    });
    if (problems === null) {
      return;
    }

    const outcome =
      problems.length === 0
        ? await this.artifacts.markAccepted(props)
        : await this.artifacts.markRejected({ ...props, problems });
    if (outcome.outcome === 'settled') {
      await this.deliver({
        artifact: found.artifact,
        version: outcome.version,
        redelivery: false,
      });
    }
  }

  async redeliver(props: { limit: number }): Promise<number> {
    const waiting = await this.artifacts.undeliveredVerdicts(props);
    let told = 0;
    const failures: unknown[] = [];
    for (const { artifact, version } of waiting) {
      try {
        await this.deliver({ artifact, version, redelivery: true });
        told += 1;
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(
        failures,
        `${failures.length} verdicts could not be told`,
      );
    }
    return told;
  }

  private async deliver(props: {
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
    redelivery: boolean;
  }): Promise<void> {
    await this.verdicts.settled({
      principalId: props.artifact.principalId,
      artifact: props.artifact,
      version: props.version,
      redelivery: props.redelivery,
    });
    await this.artifacts.markVerdictDelivered({ versionId: props.version.id });
  }
}
