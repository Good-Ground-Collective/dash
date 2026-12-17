import { z } from 'zod';

import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';

const fanOutArtifactVerdictsPropsSchema = z.object({
  listeners: z.array(z.custom<ArtifactVerdicts>()).min(1),
});

/** Tells each of its listeners about a settled version, one after another in the order given. A listener that rejects stops the rest, so the delivery is retried as a whole. */
export class FanOutArtifactVerdicts implements ArtifactVerdicts {
  private readonly listeners: ArtifactVerdicts[];

  constructor(props: z.input<typeof fanOutArtifactVerdictsPropsSchema>) {
    this.listeners = fanOutArtifactVerdictsPropsSchema.parse(props).listeners;
  }

  async settled(
    props: Parameters<ArtifactVerdicts['settled']>[0],
  ): Promise<void> {
    for (const listener of this.listeners) {
      await listener.settled(props);
    }
  }
}
