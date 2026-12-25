export type LibraryScenario =
  'few' | 'many' | 'none' | 'down' | 'no-active-workspace';

export interface StubVersion {
  version: number;
  title: string;
  variants: { key: string; label: string }[];
}

export interface StubArtifact {
  artifactId: string;
  kind: 'html' | 'document' | 'image';
  agent: string;
  ticket: string | undefined;
  minutesAgo: number;
  /** When it was published, for one placed at a set time rather than `minutesAgo`. */
  reportedAt?: string;
  openQuestionId: string | null;
  openComments: number;
  versions: StubVersion[];
}

/** The ids the stub's artifacts have, which the specs open by address. */
export const libraryArtifactIds = {
  settings: 'd0000000-0000-4000-8000-000000000051',
  notes: 'd0000000-0000-4000-8000-000000000052',
  sketch: 'd0000000-0000-4000-8000-000000000053',
  /** The mockups the Questions stub asks about, which a chat's agent publishes in the chat specs. */
  mockups: 'd0000000-0000-4000-8000-000000000031',
} as const;

/** The question that shows the release notes, which its artifact page links to. */
export const libraryQuestionId = 'c0000000-0000-4000-8000-000000000032';

/** The artifacts a scenario of the stub's library holds, newest first. */
export class ArtifactLibrarySamples {
  static of(scenario: LibraryScenario): StubArtifact[] {
    if (scenario === 'many') return ArtifactLibrarySamples.reports();
    if (scenario === 'few') return ArtifactLibrarySamples.few();
    return [];
  }

  /** What a chat's agent published: the mockups a question shows, which open in the phone's sheet, then the notes and the sketch. */
  static chat(): StubArtifact[] {
    const [settings, notes, sketch] = ArtifactLibrarySamples.few();
    return [
      {
        artifactId: libraryArtifactIds.mockups,
        kind: 'html',
        agent: 'kestrel',
        ticket: undefined,
        minutesAgo: 5,
        openQuestionId: 'c0000000-0000-4000-8000-000000000032',
        openComments: 0,
        versions: [
          {
            version: 3,
            title: 'Benches layout',
            variants: [
              { key: 'A', label: 'Dense table' },
              { key: 'B', label: 'Grouped by bench' },
            ],
          },
        ],
      },
      ...[settings, notes, sketch].flatMap((artifact) =>
        artifact === undefined ? [] : [artifact],
      ),
    ];
  }

  private static reports(): StubArtifact[] {
    return Array.from({ length: 45 }, (_, index) => ({
      artifactId: `d0000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
      kind: 'html',
      agent: 'kestrel',
      ticket: undefined,
      minutesAgo: index + 1,
      openQuestionId: null,
      openComments: 0,
      versions: [
        {
          version: 1,
          title: `Report ${String(index + 1)}`,
          variants: [{ key: 'a', label: 'Report' }],
        },
      ],
    }));
  }

  private static few(): StubArtifact[] {
    return [
      {
        artifactId: libraryArtifactIds.settings,
        kind: 'html',
        agent: 'juniper',
        ticket: 'acme-labs/app#11',
        minutesAgo: 30,
        openQuestionId: null,
        openComments: 0,
        versions: [
          {
            version: 1,
            title: 'Settings page',
            variants: [{ key: 'a', label: 'Dense table' }],
          },
          {
            version: 2,
            title: 'Settings page',
            variants: [
              { key: 'a', label: 'Dense table' },
              { key: 'b', label: 'Cards' },
            ],
          },
        ],
      },
      {
        artifactId: libraryArtifactIds.notes,
        kind: 'document',
        agent: 'juniper',
        ticket: undefined,
        minutesAgo: 240,
        openQuestionId: libraryQuestionId,
        openComments: 1,
        versions: [
          {
            version: 1,
            title: 'Release notes',
            variants: [{ key: 'reading', label: 'Notes' }],
          },
        ],
      },
      {
        artifactId: libraryArtifactIds.sketch,
        kind: 'image',
        agent: 'kestrel',
        ticket: 'acme-labs/api#41',
        minutesAgo: 3000,
        openQuestionId: null,
        openComments: 0,
        versions: [
          {
            version: 1,
            title: 'Empty inbox sketch',
            variants: [{ key: 'a', label: 'Sketch' }],
          },
        ],
      },
    ];
  }
}
