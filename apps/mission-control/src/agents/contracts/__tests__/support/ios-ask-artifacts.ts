import type { NeedsYouAskArtifact } from '#src/agents/contracts/needs-you-ask.ts';

/** The artifacts the iOS golden questions are about, one for each way a phone has to show one. */
export class IosAskArtifacts {
  static readonly MOCKUPS_ID = 'd0000000-0000-4000-8000-000000000001';

  static readonly SURVEY_BOARD_ID = 'd0000000-0000-4000-8000-000000000002';

  static readonly PHONE_CARDS_ID = 'd0000000-0000-4000-8000-000000000003';

  static readonly ROLLOUT_NOTES_ID = 'd0000000-0000-4000-8000-000000000004';

  static readonly CART_FLOW_ID = 'd0000000-0000-4000-8000-000000000005';

  /** Designed for both widths, with a later variant that has no render yet. */
  static mockups(): NeedsYouAskArtifact {
    return {
      artifactId: IosAskArtifacts.MOCKUPS_ID,
      versionId: 'e0000000-0000-4000-8000-000000000003',
      title: 'Benches layout',
      kind: 'html',
      widths: ['compact', 'wide'],
      version: 3,
      versions: 3,
      openComments: 2,
      history: [
        {
          version: 2,
          versionId: 'e0000000-0000-4000-8000-000000000002',
          variants: [{ key: 'A', label: 'Dense table' }],
        },
        {
          version: 3,
          versionId: 'e0000000-0000-4000-8000-000000000003',
          variants: [
            { key: 'A', label: 'Dense table', description: 'Rows by bench' },
            { key: 'B', label: 'Grouped by bench' },
          ],
        },
      ],
      variants: [
        {
          key: 'A',
          label: 'Dense table',
          description: 'Rows by bench',
          thumbnails: IosAskArtifacts.renders('A'),
        },
        { key: 'B', label: 'Grouped by bench', thumbnails: {} },
      ],
    };
  }

  /** A page designed only for a wide screen. */
  static surveyBoard(): NeedsYouAskArtifact {
    return IosAskArtifacts.firstVersion({
      artifactId: IosAskArtifacts.SURVEY_BOARD_ID,
      versionId: 'e0000000-0000-4000-8000-000000000004',
      title: 'Survey board',
      kind: 'html',
      widths: ['wide'],
      variants: [
        {
          key: 'A',
          label: 'Wide board',
          thumbnails: IosAskArtifacts.renders('board'),
        },
      ],
    });
  }

  /** A diagram designed only for a wide screen. */
  static releaseTimeline(): NeedsYouAskArtifact {
    return IosAskArtifacts.firstVersion({
      artifactId: 'd0000000-0000-4000-8000-000000000006',
      versionId: 'e0000000-0000-4000-8000-000000000008',
      title: 'Release timeline',
      kind: 'mermaid',
      widths: ['wide'],
      variants: [
        {
          key: 'A',
          label: 'By week',
          thumbnails: IosAskArtifacts.renders('timeline'),
        },
      ],
    });
  }

  /** A diagram designed only for a phone. */
  static phoneCards(): NeedsYouAskArtifact {
    return IosAskArtifacts.firstVersion({
      artifactId: IosAskArtifacts.PHONE_CARDS_ID,
      versionId: 'e0000000-0000-4000-8000-000000000005',
      title: 'Bench cards',
      kind: 'mermaid',
      widths: ['compact'],
      variants: [
        { key: 'A', label: 'Stacked cards', thumbnails: {} },
        { key: 'B', label: 'Swipe cards', thumbnails: {} },
      ],
    });
  }

  /** A document marked wide, which still reads at any width. */
  static rolloutNotes(): NeedsYouAskArtifact {
    return IosAskArtifacts.firstVersion({
      artifactId: IosAskArtifacts.ROLLOUT_NOTES_ID,
      versionId: 'e0000000-0000-4000-8000-000000000006',
      title: 'Rollout notes',
      kind: 'document',
      widths: ['wide'],
      variants: [{ key: 'A', label: 'Notes', thumbnails: {} }],
    });
  }

  /** A diagram that names no width it was designed for. */
  static cartFlow(): NeedsYouAskArtifact {
    return IosAskArtifacts.firstVersion({
      artifactId: IosAskArtifacts.CART_FLOW_ID,
      versionId: 'e0000000-0000-4000-8000-000000000007',
      title: 'Cart flow',
      kind: 'mermaid',
      widths: [],
      variants: [{ key: 'A', label: 'Flow', thumbnails: {} }],
    });
  }

  private static renders(name: string) {
    return {
      compact: `https://thumbnails.example.test/t/${name}-compact.png`,
      wide: `https://thumbnails.example.test/t/${name}-wide.png`,
    };
  }

  /** An artifact whose only accepted version is the one shown. */
  private static firstVersion(
    props: Pick<
      NeedsYouAskArtifact,
      'artifactId' | 'versionId' | 'title' | 'kind' | 'widths' | 'variants'
    >,
  ): NeedsYouAskArtifact {
    return {
      ...props,
      version: 1,
      versions: 1,
      openComments: 0,
      history: [
        {
          version: 1,
          versionId: props.versionId,
          variants: props.variants.map(({ key, label }) => ({ key, label })),
        },
      ],
    };
  }
}
