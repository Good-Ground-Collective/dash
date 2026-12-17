import { ArtifactVariantChoices } from '#lib/artifacts/artifact-variant-choices.ts';
import {
  StudioWidths,
  type StudioWidth,
  type StudioWidthOption,
} from '#lib/artifacts/studio/studio-widths.ts';
import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
import type {
  NeedsYouAsk,
  NeedsYouAskArtifact,
} from '#lib/needs-you/needs-you-ask-contracts.ts';

export type { StudioWidth, StudioWidthOption };

/** Compare shows every variant side by side; a variant view shows that one alone. Compare is not a variant key, so a variant keyed `compare` stays a variant. */
export type StudioViewChoice =
  | { readonly kind: 'compare' }
  | { readonly kind: 'variant'; readonly variantKey: string };

export interface StudioViewOption {
  /** Tells the options apart in a keyed list, whatever the variants are keyed. */
  id: string;
  choice: StudioViewChoice;
  label: string;
  selected: boolean;
}

export interface StudioVersionOption {
  version: number;
  label: string;
}

export interface StudioFrame {
  variantKey: string;
  title: string;
  file: string;
  recommended: boolean;
  /** Whether an option of the question stands for this variant, which is what "Choose this" proposes. */
  choosable: boolean;
  /** The version to load, `null` when Mission Control sent no id for it. */
  versionId: string | null;
  /** The CSS pixel width the frame runs at, `null` to fill its column. */
  pixels: number | null;
}

/** What Studio draws for an artifact, given the view, width and version the person chose. */
export interface StudioModel {
  /** Compare plus one per variant. Empty when the artifact has a single variant, as there is nothing to switch. */
  views: StudioViewOption[];
  view: StudioViewChoice;
  widths: StudioWidthOption[];
  width: StudioWidth;
  frames: StudioFrame[];
  /** Whether the shown version has a single variant, which is reviewed directly: no variant label, no comparison controls and the widest supported width. */
  single: boolean;
  versions: StudioVersionOption[];
  /** The version the frames show. */
  shownVersion: number;
  latestVersion: number;
  /** “v3 of 3”. */
  versionLabel: string;
  /** “Viewing v1 of 3” while an earlier version shows, else `null`. */
  viewingNote: string | null;
}

/** One variant as a version offered it. */
interface StudioVariantEntry {
  key: string;
  label: string;
  description?: string | undefined;
}

/** One version of the artifact, with the id its frame loads and the variants it offered. */
interface StudioVersionEntry {
  version: number;
  versionId: string | null;
  /** An older version keeps the kind it was reported with, even when a newer version has another. */
  kind: NeedsYouAskArtifact['kind'];
  widths: NeedsYouAskArtifact['widths'];
  variants: StudioVariantEntry[];
}

/** Works out what Studio shows from the artifact and what the person chose, so the page only draws it. */
export class StudioViewModel {
  static readonly COMPARE: StudioViewChoice = { kind: 'compare' };
  /** The CSS pixel width of a compact frame. A wide frame takes its column. */
  static readonly COMPACT_PIXELS = 420;

  /** `view`, `width` and `viewing` are what the person asked for. One that does not apply, such as a width the artifact was not designed for or a version it does not have, falls back to the default: Compare, Compact (else Wide) and the newest version. A single variant defaults to Wide (else Compact). The default follows the shown version, as its labels and frames do, so with no width asked, moving between a one-variant and a two-variant version flips between Wide and Compact. */
  static of(props: {
    ask: Pick<NeedsYouAsk, 'questions'>;
    artifact: NeedsYouAskArtifact;
    view: StudioViewChoice;
    width: StudioWidth | null;
    viewing: number | null;
  }): StudioModel {
    const { ask, artifact } = props;
    const versions = StudioViewModel.versionOptions(artifact);
    const shown = StudioViewModel.shownVersion({
      artifact,
      asked: props.viewing,
    });
    const widths = StudioWidths.options(shown);
    const single = StudioWording.isSingle(shown.variants);
    const width = StudioWidths.of({
      widths,
      asked: props.width,
      widest: single,
    });
    const view = StudioViewModel.viewOf({
      variants: shown.variants,
      asked: props.view,
    });
    const latest = artifact.version;

    return {
      views: StudioViewModel.viewOptions({ variants: shown.variants, view }),
      view,
      widths,
      width,
      single,
      frames: StudioViewModel.frames({
        ask,
        artifact,
        shown,
        view,
        width,
      }),
      versions,
      shownVersion: shown.version,
      latestVersion: latest,
      versionLabel: StudioWording.versionOf({ shown: shown.version, latest }),
      viewingNote:
        shown.version === latest
          ? null
          : StudioWording.viewing({ shown: shown.version, latest }),
    };
  }

  private static frames(props: {
    ask: Pick<NeedsYouAsk, 'questions'>;
    artifact: NeedsYouAskArtifact;
    shown: StudioVersionEntry;
    view: StudioViewChoice;
    width: StudioWidth;
  }): StudioFrame[] {
    const { ask, artifact, shown, view } = props;
    return shown.variants
      .filter(
        (variant) => view.kind === 'compare' || variant.key === view.variantKey,
      )
      .map((variant) => {
        const choice = ArtifactVariantChoices.find(ask, {
          artifactId: artifact.artifactId,
          variantKey: variant.key,
        });
        return {
          variantKey: variant.key,
          title: StudioWording.frameTitle(variant, shown.variants),
          file: StudioWording.frameFile(artifact.title),
          recommended: choice?.recommended ?? false,
          choosable: choice !== null,
          versionId: shown.versionId,
          pixels:
            props.width === 'compact' ? StudioViewModel.COMPACT_PIXELS : null,
        };
      });
  }

  private static viewOptions(props: {
    variants: StudioVariantEntry[];
    view: StudioViewChoice;
  }): StudioViewOption[] {
    const { variants, view } = props;
    if (variants.length < 2) return [];
    return [
      {
        id: 'compare',
        choice: StudioViewModel.COMPARE,
        label: StudioWording.COMPARE,
        selected: view.kind === 'compare',
      },
      ...variants.map((variant) => ({
        id: `variant:${variant.key}`,
        choice: { kind: 'variant' as const, variantKey: variant.key },
        label: StudioWording.only(variant.key),
        selected: view.kind === 'variant' && view.variantKey === variant.key,
      })),
    ];
  }

  private static viewOf(props: {
    variants: StudioVariantEntry[];
    asked: StudioViewChoice;
  }): StudioViewChoice {
    const { asked } = props;
    if (asked.kind === 'compare' || props.variants.length < 2) {
      return StudioViewModel.COMPARE;
    }
    const known = props.variants.some(({ key }) => key === asked.variantKey);
    return known ? asked : StudioViewModel.COMPARE;
  }

  private static history(artifact: NeedsYouAskArtifact): StudioVersionEntry[] {
    if (artifact.history !== undefined && artifact.history.length > 0) {
      return artifact.history.map((entry) => ({
        version: entry.version,
        versionId: entry.versionId,
        kind: entry.kind ?? artifact.kind,
        widths: entry.widths ?? artifact.widths,
        variants: entry.variants ?? artifact.variants,
      }));
    }
    return [
      {
        version: artifact.version,
        versionId: artifact.versionId ?? null,
        kind: artifact.kind,
        widths: artifact.widths,
        variants: artifact.variants,
      },
    ];
  }

  private static versionOptions(
    artifact: NeedsYouAskArtifact,
  ): StudioVersionOption[] {
    return StudioViewModel.history(artifact)
      .map(({ version }) => ({
        version,
        label: StudioWording.version(version),
      }))
      .toSorted((left, right) => right.version - left.version);
  }

  private static shownVersion(props: {
    artifact: NeedsYouAskArtifact;
    asked: number | null;
  }): StudioVersionEntry {
    const { artifact } = props;
    const entries = StudioViewModel.history(artifact);
    const asked = entries.find(({ version }) => version === props.asked);
    if (asked !== undefined) return asked;
    const latest = entries.find(({ version }) => version === artifact.version);
    return {
      version: artifact.version,
      versionId: latest?.versionId ?? artifact.versionId ?? null,
      kind: artifact.kind,
      widths: artifact.widths,
      variants: artifact.variants,
    };
  }
}
