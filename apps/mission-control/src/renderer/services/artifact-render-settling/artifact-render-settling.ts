import { z } from 'zod';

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
  /** Settles the version once every render it needs has ended: accepted when each is `ok` and overflows by no more than a pixel, rejected with the problems otherwise, and then tells the verdicts. A version still waiting on a render, or already settled, is left alone, so asking again is safe. */
  settle(props: { versionId: string }): Promise<void>;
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
    if (found === null || found.version.status !== 'pending') {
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
      await this.verdicts.settled({
        principalId: found.artifact.principalId,
        artifact: found.artifact,
        version: outcome.version,
      });
    }
  }
}
