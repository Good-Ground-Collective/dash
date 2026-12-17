import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';

export type StudioWidth = 'compact' | 'wide';

export interface StudioWidthOption {
  width: StudioWidth;
  label: string;
  /** Whether the artifact declares it was designed for this width. */
  enabled: boolean;
}

/** Which widths an artifact supports and which one Studio opens it at. */
export class StudioWidths {
  /** A document is a reading page: it fills the stage (or the phone's width) and sets its own reading column, so it has no width to choose. */
  static reads(artifact: Pick<NeedsYouAskArtifact, 'kind'>): boolean {
    return artifact.kind === 'document';
  }

  /** Empty for a document, which offers no width toggle. */
  static options(
    artifact: Pick<NeedsYouAskArtifact, 'kind' | 'widths'>,
  ): StudioWidthOption[] {
    if (StudioWidths.reads(artifact)) return [];
    const declared =
      artifact.widths.length === 0 ? ['compact', 'wide'] : artifact.widths;
    return [
      {
        width: 'compact',
        label: StudioWording.COMPACT,
        enabled: declared.includes('compact'),
      },
      {
        width: 'wide',
        label: StudioWording.WIDE,
        enabled: declared.includes('wide'),
      },
    ];
  }

  static of(props: {
    widths: StudioWidthOption[];
    asked: StudioWidth | null;
    widest: boolean;
  }): StudioWidth {
    if (props.widths.length === 0) return 'wide';
    const enabled = props.widths.filter(({ enabled: on }) => on);
    const asked = enabled.find(({ width }) => width === props.asked);
    const fallback = props.widest
      ? (enabled.find(({ width }) => width === 'wide') ?? enabled[0])
      : enabled[0];
    return asked?.width ?? fallback?.width ?? 'compact';
  }
}
