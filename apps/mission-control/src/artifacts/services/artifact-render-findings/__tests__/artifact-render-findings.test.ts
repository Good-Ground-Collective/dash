import { describe, expect, it } from 'vitest';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import type {
  ArtifactRenderRecord,
  ArtifactVersionRecord,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRenderFindings } from '#src/artifacts/services/artifact-render-findings/artifact-render-findings.ts';

/** A version of html with variant `a`, and renders of it. */
class FindingFixtures {
  static version(
    overrides: Partial<ArtifactVersionRecord> = {},
  ): ArtifactVersionRecord {
    const input = ArtifactFixtures.version(ArtifactFixtures.envelope(1));
    return {
      id: input.versionId,
      artifactId: input.artifactId,
      version: 1,
      title: input.title,
      kind: 'html',
      links: null,
      audience: 'record',
      widths: ['compact', 'wide'],
      variants: input.variants,
      addresses: [],
      status: 'pending',
      problems: null,
      verdictDeliveredAt: null,
      createdAt: new Date(0),
      ...overrides,
    };
  }

  static render(
    width: ArtifactWidth,
    overrides: Partial<ArtifactRenderRecord> = {},
  ): ArtifactRenderRecord {
    return {
      id: `${width}-render`,
      versionId: ArtifactFixtures.envelope(1),
      variantKey: 'a',
      width,
      status: 'ok',
      overflowPx: 0,
      failure: null,
      thumbnailSha256: null,
      attempts: 1,
      claimId: null,
      ...overrides,
    };
  }
}

const { render, version } = FindingFixtures;

describe('ArtifactRenderFindings expectations', () => {
  it.each(['html', 'image', 'markdown', 'mermaid'] as const)(
    'expects one render for each variant at each width of a %s version',
    (kind) => {
      expect(ArtifactRenderFindings.expected(version({ kind }))).toBe(2);
    },
  );

  it('cannot judge while a render is missing or pending', () => {
    expect(
      ArtifactRenderFindings.problemsOf({
        version: version(),
        renders: [render('compact')],
      }),
    ).toBeNull();
    expect(
      ArtifactRenderFindings.problemsOf({
        version: version(),
        renders: [render('compact'), render('wide', { status: 'pending' })],
      }),
    ).toBeNull();
  });
});

describe('ArtifactRenderFindings problems', () => {
  it('finds nothing wrong with renders that are ok, whatever a pixel of overflow', () => {
    expect(
      ArtifactRenderFindings.problemsOf({
        version: version(),
        renders: [render('compact', { overflowPx: 1 }), render('wide')],
      }),
    ).toEqual([]);
  });

  it('names the width an overflow was found at', () => {
    expect(
      ArtifactRenderFindings.problemsOf({
        version: version(),
        renders: [render('compact', { overflowPx: 2 }), render('wide')],
      }),
    ).toEqual([
      {
        code: 'overflow',
        width: 'compact',
        message: 'Variant “a” is 2 px wider than the 420 px viewport.',
      },
    ]);
  });

  it('reports a failed render with its reason, cut to fit a status message', () => {
    const [problem] =
      ArtifactRenderFindings.problemsOf({
        version: version(),
        renders: [
          render('compact'),
          render('wide', { status: 'failed', failure: 'x'.repeat(900) }),
        ],
      }) ?? [];

    expect(problem).toMatchObject({ code: 'render-failed', width: 'wide' });
    expect(problem?.message).toHaveLength(500);
    expect(
      problem?.message.startsWith('Variant “a” could not be rendered'),
    ).toBe(true);
  });
});
