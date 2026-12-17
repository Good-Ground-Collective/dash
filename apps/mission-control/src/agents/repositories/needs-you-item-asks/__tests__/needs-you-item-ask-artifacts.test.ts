import { describe, expect, it } from 'vitest';

import { NeedsYouItemAskArtifacts } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-ask-artifacts.ts';
import type {
  ArtifactHistory,
  ArtifactRenderRecord,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';

const origin = 'https://artifacts.doublel.studio';

/** An artifact of one question with an accepted version 1 and a rejected version 2, and the renders a test gives it. */
class AskFixtures {
  static readonly QUESTION_ID = '30000000-0000-4000-8000-000000000001';
  static readonly ARTIFACT_ID = '10000000-0000-4000-8000-000000000001';

  static sha(letter: string) {
    return letter.repeat(64);
  }

  static render(props: {
    versionId: string;
    width: ArtifactWidth;
    thumbnailSha256: string | null;
    status?: ArtifactRenderRecord['status'];
  }): ArtifactRenderRecord {
    return {
      id: `${props.versionId}-a-${props.width}`,
      variantKey: 'a',
      overflowPx: 0,
      failure: null,
      attempts: 1,
      claimId: null,
      status: 'ok',
      ...props,
    };
  }

  static thumbnailsOf(
    renders: ArtifactRenderRecord[],
    thumbnailOrigin: string | null,
  ) {
    const [artifact] = NeedsYouItemAskArtifacts.forQuestion({
      histories: [AskFixtures.historyOf(renders)],
      openComments: new Map(),
      thumbnailOrigin,
      questionId: AskFixtures.QUESTION_ID,
    });
    return artifact?.variants[0]?.thumbnails;
  }

  static historyOf(renders: ArtifactRenderRecord[]): ArtifactHistory {
    const version = (n: number, status: 'accepted' | 'rejected') => ({
      id: `version-${n}`,
      artifactId: AskFixtures.ARTIFACT_ID,
      version: n,
      title: 'Login',
      kind: 'html' as const,
      links: null,
      audience: 'record' as const,
      widths: ['compact' as const, 'wide' as const],
      variants: [
        {
          key: 'a',
          label: 'A',
          sha256: AskFixtures.sha('f'),
          bytes: 10,
          mediaType: 'text/html' as const,
        },
      ],
      addresses: [],
      status,
      problems: null,
      verdictDeliveredAt: null,
      createdAt: new Date(0),
    });
    return {
      questionIds: [AskFixtures.QUESTION_ID],
      artifact: {
        id: AskFixtures.ARTIFACT_ID,
        principalId: 'principal',
        sessionId: 'session',
        agentId: null,
        title: 'Login',
        kind: 'html',
        links: null,
        latestVersion: 2,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      },
      versions: [version(1, 'accepted'), version(2, 'rejected')],
      renders,
    };
  }
}

const { render, sha, thumbnailsOf } = AskFixtures;

describe('NeedsYouItemAskArtifacts thumbnails', () => {
  const compact = render({
    versionId: 'version-1',
    width: 'compact',
    thumbnailSha256: sha('c'),
  });
  const wide = render({
    versionId: 'version-1',
    width: 'wide',
    thumbnailSha256: sha('d'),
  });

  it('are the origin’s thumbnail URLs of the shown version’s finished renders', () => {
    expect(thumbnailsOf([compact, wide], origin)).toEqual({
      compact: `${origin}/t/${sha('c')}.png`,
      wide: `${origin}/t/${sha('d')}.png`,
    });
  });

  it('leave out a width that has no finished render', () => {
    const failed = render({
      versionId: 'version-1',
      width: 'wide',
      thumbnailSha256: null,
      status: 'failed',
    });

    expect(thumbnailsOf([compact, failed], origin)).toEqual({
      compact: `${origin}/t/${sha('c')}.png`,
    });
  });
});

describe('NeedsYouItemAskArtifacts version', () => {
  it('names the newest accepted version, which the live frame loads', () => {
    const [artifact] = NeedsYouItemAskArtifacts.forQuestion({
      histories: [AskFixtures.historyOf([])],
      openComments: new Map(),
      thumbnailOrigin: null,
      questionId: AskFixtures.QUESTION_ID,
    });

    expect(artifact?.versionId).toBe('version-1');
    expect(artifact?.version).toBe(1);
  });

  it('lists every accepted version with its id and the variants it offered, so Studio can load an earlier one', () => {
    const history = AskFixtures.historyOf([]);
    const [first, second] = history.versions;
    const base = first?.variants[0];
    if (first === undefined || second === undefined || base === undefined) {
      throw new Error('The fixture has two versions with a variant');
    }
    const added = { ...base, key: 'b', label: 'B', description: 'Added in v2' };
    const [artifact] = NeedsYouItemAskArtifacts.forQuestion({
      histories: [
        {
          ...history,
          versions: [
            { ...first, status: 'accepted' as const },
            {
              ...second,
              status: 'accepted' as const,
              variants: [...second.variants, added],
            },
          ],
        },
      ],
      openComments: new Map(),
      thumbnailOrigin: null,
      questionId: AskFixtures.QUESTION_ID,
    });

    expect(artifact?.history).toEqual([
      {
        version: 1,
        versionId: 'version-1',
        variants: [{ key: 'a', label: 'A' }],
      },
      {
        version: 2,
        versionId: 'version-2',
        variants: [
          { key: 'a', label: 'A' },
          { key: 'b', label: 'B', description: 'Added in v2' },
        ],
      },
    ]);
  });
});

describe('NeedsYouItemAskArtifacts thumbnails that are not shown', () => {
  it('ignore the renders of a version that is not the one shown', () => {
    const other = render({
      versionId: 'version-2',
      width: 'compact',
      thumbnailSha256: sha('e'),
    });

    expect(thumbnailsOf([other], origin)).toEqual({});
  });

  it('are absent while there is no origin to serve them', () => {
    const compact = render({
      versionId: 'version-1',
      width: 'compact',
      thumbnailSha256: sha('c'),
    });

    expect(thumbnailsOf([compact], null)).toEqual({});
  });
});
