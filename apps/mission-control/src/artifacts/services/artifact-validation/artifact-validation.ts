import type {
  ArtifactKind,
  ArtifactMediaType,
  ArtifactProblem,
} from '#src/artifacts/contracts/artifact-records.ts';
import { artifactKindMediaTypes } from '#src/artifacts/definitions/artifact-kind-media-types/artifact-kind-media-types.ts';
import type { MarkupFindings } from '#src/artifacts/services/artifact-validation/markup-findings.ts';
import { MarkupScan } from '#src/artifacts/services/artifact-validation/markup-scan.ts';

/** One variant of a version as validation sees it: its declared media type and its bytes, or `null` when the store has none. */
export interface ArtifactVariantContent {
  key: string;
  mediaType: ArtifactMediaType;
  content: Uint8Array | null;
}

const sampledReferences = 3;
const sampledReferenceCharacters = 80;

export interface ArtifactValidation {
  /** The problems that keep a version from being shown, empty when it passes. Reads the content as text and never runs it. */
  validate(props: {
    kind: ArtifactKind;
    variants: ArtifactVariantContent[];
  }): ArtifactProblem[];
}

/** Checks each variant of a version against what Dash will and won't show: the media type must suit the kind, HTML must fit a phone and load nothing from outside, and an SVG must be inert. */
export class StaticArtifactValidation implements ArtifactValidation {
  validate(props: {
    kind: ArtifactKind;
    variants: ArtifactVariantContent[];
  }): ArtifactProblem[] {
    return props.variants.flatMap((variant) =>
      this.validateVariant(props.kind, variant),
    );
  }

  private validateVariant(
    kind: ArtifactKind,
    variant: ArtifactVariantContent,
  ): ArtifactProblem[] {
    const allowed: readonly ArtifactMediaType[] = artifactKindMediaTypes[kind];
    if (!allowed.includes(variant.mediaType)) {
      return [
        {
          code: 'unsupported-kind',
          message: `Variant “${variant.key}” is ${variant.mediaType}, which an artifact of kind ${kind} cannot be.`,
        },
      ];
    }
    if (
      variant.mediaType !== 'text/html' &&
      variant.mediaType !== 'image/svg+xml'
    ) {
      return [];
    }
    if (variant.content === null) {
      return [
        {
          code: 'hash-mismatch',
          message: `Variant “${variant.key}” has no stored content to check.`,
        },
      ];
    }

    const markup = StaticArtifactValidation.decode(variant.content);
    if (markup === null) {
      return [
        {
          code: 'unsupported-kind',
          message: `Variant “${variant.key}” is in an encoding that cannot be checked, so it cannot be shown.`,
        },
      ];
    }
    const findings = MarkupScan.scan(markup, variant.mediaType);
    if (findings.unreadable !== null) {
      return [
        {
          code: 'unsupported-kind',
          message: `Variant “${variant.key}” cannot be shown: ${findings.unreadable}.`,
        },
      ];
    }
    return variant.mediaType === 'text/html'
      ? StaticArtifactValidation.htmlProblems(variant.key, findings)
      : StaticArtifactValidation.svgProblems(variant.key, findings);
  }

  /** The text as a browser would read it, by its byte order mark, or `null` when it is in an encoding that cannot be checked: four bytes to a character, or text holding NUL characters. */
  private static decode(content: Uint8Array): string | null {
    const [first, second, third, fourth] = content;
    let encoding = 'utf-8';
    if (first === 0xff && second === 0xfe && third === 0 && fourth === 0) {
      return null;
    }
    if (first === 0 && second === 0 && third === 0xfe && fourth === 0xff) {
      return null;
    }
    if (first === 0xff && second === 0xfe) {
      encoding = 'utf-16le';
    } else if (first === 0xfe && second === 0xff) {
      encoding = 'utf-16be';
    }
    const text = new TextDecoder(encoding).decode(content);
    return text.includes('\u0000') ? null : text;
  }

  private static htmlProblems(
    key: string,
    findings: MarkupFindings,
  ): ArtifactProblem[] {
    const problems: ArtifactProblem[] = [];
    if (!findings.viewport) {
      problems.push({
        code: 'missing-viewport',
        message: `Variant “${key}” has no <meta name="viewport">, so it cannot be laid out for a phone.`,
      });
    }
    if (findings.base) {
      problems.push({
        code: 'external-resource',
        message: `Variant “${key}” sets a <base>, which changes where every relative URL points.`,
      });
    }
    if (findings.refresh) {
      problems.push({
        code: 'external-resource',
        message: `Variant “${key}” redirects itself with <meta http-equiv="refresh">.`,
      });
    }
    return [
      ...problems,
      ...StaticArtifactValidation.referenceProblems(key, findings),
    ];
  }

  private static svgProblems(
    key: string,
    findings: MarkupFindings,
  ): ArtifactProblem[] {
    const problems = StaticArtifactValidation.referenceProblems(key, findings);
    if (findings.scripts) {
      problems.push({
        code: 'external-resource',
        message: `Variant “${key}” is an SVG that holds script, which an image may not.`,
      });
    }
    return problems;
  }

  private static referenceProblems(
    key: string,
    findings: MarkupFindings,
  ): ArtifactProblem[] {
    if (findings.externalReferences.length === 0) {
      return [];
    }
    const distinct = [...new Set(findings.externalReferences)];
    const shown = distinct
      .slice(0, sampledReferences)
      .map((url) => url.trim().slice(0, sampledReferenceCharacters))
      .join(', ');
    const more =
      distinct.length > sampledReferences
        ? ` and ${distinct.length - sampledReferences} more`
        : '';
    return [
      {
        code: 'external-resource',
        message: `Variant “${key}” loads from outside the artifact: ${shown}${more}. Inline the content as a data: URL.`,
      },
    ];
  }
}
