/** Who an artifact is for: `owner` when it was made for the owner to look at, `record` when it is kept as evidence. */
export const artifactAudiences = ['owner', 'record'] as const;

export type ArtifactAudience = (typeof artifactAudiences)[number];

/** Settles the `audience` an agent sent into one Dash stores. */
export class ArtifactAudiences {
  /** `owner` stays `owner`. Any other value, or none, is `record`, because the standards leave `audience` an open string. */
  static of(sent: string | undefined): ArtifactAudience {
    return sent === 'owner' ? 'owner' : 'record';
  }
}
