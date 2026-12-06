import type {
  ArtifactProblem,
  ArtifactRenderRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { artifactRenderedKinds } from '#src/artifacts/definitions/artifact-rendered-kinds/artifact-rendered-kinds.ts';
import { artifactRenderLimits } from '#src/artifacts/definitions/artifact-render-limits/artifact-render-limits.ts';
import { artifactRenderViewports } from '#src/artifacts/definitions/artifact-render-viewports/artifact-render-viewports.ts';

const problemMessageLimit = 500;
const problemLimit = 20;

/** What the renders of a version say about whether it may be shown. */
export class ArtifactRenderFindings {
  /** How many renders a version needs before it can be judged: one for each variant at each width it declares, or none for a kind that is not rendered. */
  static expected(version: ArtifactVersionRecord): number {
    const rendered: readonly string[] = artifactRenderedKinds;
    return rendered.includes(version.kind)
      ? version.variants.length * version.widths.length
      : 0;
  }

  /** The problems the renders found, none when every render is `ok` within the overflow tolerance, or null while a render is missing or still pending. */
  static problemsOf(props: {
    version: ArtifactVersionRecord;
    renders: ArtifactRenderRecord[];
  }): ArtifactProblem[] | null {
    const { version, renders } = props;
    const expected = ArtifactRenderFindings.expected(version);
    if (
      renders.length < expected ||
      renders.some(({ status }) => status === 'pending')
    ) {
      return null;
    }
    return renders
      .flatMap((render) => ArtifactRenderFindings.problemOf(render))
      .slice(0, problemLimit);
  }

  private static problemOf(render: ArtifactRenderRecord): ArtifactProblem[] {
    const pixels = artifactRenderViewports[render.width].width;
    const overflow = render.overflowPx ?? 0;
    if (render.status === 'failed') {
      return [
        {
          code: 'render-failed',
          message:
            `Variant “${render.variantKey}” could not be rendered at ${pixels} px: ${render.failure ?? 'it did not render'}`.slice(
              0,
              problemMessageLimit,
            ),
          width: render.width,
        },
      ];
    }
    if (overflow > artifactRenderLimits.overflowTolerancePixels) {
      return [
        {
          code: 'overflow',
          message: `Variant “${render.variantKey}” is ${overflow} px wider than the ${pixels} px viewport.`,
          width: render.width,
        },
      ];
    }
    return [];
  }
}
