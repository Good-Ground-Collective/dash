import type {
  NeedsYouAskArtifact,
  NeedsYouAskOption,
} from '#lib/needs-you/needs-you-ask-contracts.ts';

type ArtifactVariant = NeedsYouAskArtifact['variants'][number];

/** The words an artifact on a question card shows, and which render of it the card draws. */
export class ArtifactsWording {
  static readonly RECOMMENDED = 'Recommended';
  static readonly OPEN = 'Open';
  static readonly OPEN_ON_DESKTOP = 'Open on desktop';
  static readonly WIDE_ONLY = 'Built for a wide screen.';
  static readonly LINK_COPIED =
    'Link copied. Open it on a desktop screen to see the whole artifact.';
  static readonly LINK_NOT_COPIED =
    "Couldn't copy the link. Open Dash on a desktop screen and find this question in Questions.";
  static readonly THUMBNAIL_MISSING = 'Preview not ready';

  /** “v3”. */
  static version(version: number): string {
    return `v${version}`;
  }

  /** “No open comments”, “1 open comment” or “4 open comments”. */
  static openComments(count: number): string {
    if (count === 0) return 'No open comments';
    return count === 1 ? '1 open comment' : `${count} open comments`;
  }

  /** What a screen reader says for a variant's thumbnail. */
  static thumbnailAlt(props: {
    artifact: NeedsYouAskArtifact;
    variant: ArtifactVariant;
  }): string {
    const { artifact, variant } = props;
    return `Preview of ${variant.label}, ${artifact.title} ${ArtifactsWording.version(artifact.version)}`;
  }

  /** The name of the thumbnail button that opens the sheet at a variant: “Open Dense table”. */
  static openVariant(variant: ArtifactVariant): string {
    return `Open ${variant.label}`;
  }

  /** The name of the button that picks the option a variant stands for. */
  static choose(variant: ArtifactVariant): string {
    return `Choose ${variant.key}: ${variant.label}`;
  }

  /** Whether the artifact was only designed for the wide width, which a phone can't show live. */
  static isWideOnly(artifact: NeedsYouAskArtifact): boolean {
    return artifact.widths.length > 0 && !artifact.widths.includes('compact');
  }

  /** Whether the sheet can show the question's artifacts on this screen. A phone can't show an artifact built only for the wide width, so when every artifact is wide-only the card offers "Open on desktop" instead of Open. */
  static opensInSheet(props: {
    artifacts: readonly NeedsYouAskArtifact[];
    phone: boolean;
  }): boolean {
    if (props.artifacts.length === 0) return false;
    if (!props.phone) return true;
    return props.artifacts.some(
      (artifact) => !ArtifactsWording.isWideOnly(artifact),
    );
  }

  /** The thumbnail a card draws for a variant: the compact render, or the wide one for a wide-only artifact. `null` while that render is not finished. */
  static thumbnailUrl(props: {
    artifact: NeedsYouAskArtifact;
    variant: ArtifactVariant;
  }): string | null {
    const width = ArtifactsWording.isWideOnly(props.artifact)
      ? 'wide'
      : 'compact';
    return props.variant.thumbnails[width] ?? null;
  }

  /** The key an option shows when it stands for a variant that is on the card, “A” or “B”. `null` for any other option. */
  static optionKey(props: {
    option: NeedsYouAskOption;
    artifacts: readonly NeedsYouAskArtifact[];
  }): string | null {
    const { variant } = props.option;
    if (variant === undefined) return null;
    const artifact = props.artifacts.find(
      (candidate) => candidate.artifactId === variant.artifactId,
    );
    return artifact?.variants.some((held) => held.key === variant.key) === true
      ? variant.key
      : null;
  }

  /** Where Studio shows the question, on the web origin. */
  static studioLink(props: { origin: string; questionId: string }): string {
    return new URL(`/questions/${props.questionId}`, props.origin).href;
  }
}
