import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';

/** The option of a question that picking a variant stands for. */
export interface ArtifactVariantChoice {
  block: number;
  option: number;
  recommended: boolean;
}

/** One variant of one artifact. */
export interface ArtifactVariantRef {
  artifactId: string;
  variantKey: string;
}

/** How the options of a question and the variants of its artifacts point at each other. */
export class ArtifactVariantChoices {
  /** The first option that names the variant, `null` when the question has none. */
  static find(
    ask: NeedsYouAsk,
    ref: ArtifactVariantRef,
  ): ArtifactVariantChoice | null {
    for (const [block, question] of ask.questions.entries()) {
      const option = question.options.findIndex(
        (candidate) =>
          candidate.variant?.artifactId === ref.artifactId &&
          candidate.variant.key === ref.variantKey,
      );
      if (option !== -1) {
        return {
          block,
          option,
          recommended: question.options[option]?.label === question.recommended,
        };
      }
    }
    return null;
  }

  /** The variant to show when the sheet opens: the one the person picked, else the first of the first artifact. `null` when the card has no variant. */
  static requested(props: {
    ask: NeedsYouAsk;
    picked: (block: number) => readonly number[];
  }): ArtifactVariantRef | null {
    const { ask } = props;

    for (const [block, question] of ask.questions.entries()) {
      for (const position of props.picked(block)) {
        const variant = question.options[position]?.variant;
        if (variant === undefined) continue;
        const ref = { artifactId: variant.artifactId, variantKey: variant.key };
        if (ArtifactVariantChoices.shows(ask, ref)) return ref;
      }
    }

    const first = ask.artifacts?.find(
      (artifact) => artifact.variants.length > 0,
    );
    const variant = first?.variants[0];
    if (first === undefined || variant === undefined) return null;
    return { artifactId: first.artifactId, variantKey: variant.key };
  }

  private static shows(ask: NeedsYouAsk, ref: ArtifactVariantRef): boolean {
    return (ask.artifacts ?? []).some(
      (artifact) =>
        artifact.artifactId === ref.artifactId &&
        artifact.variants.some((variant) => variant.key === ref.variantKey),
    );
  }
}
