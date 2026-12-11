import type { StubSession } from './needs-you-items.ts';
import type { StubAskBody } from './stub-ask-dating.ts';

/** An artifact attached to a question, with the thumbnail of each variant at each width that has rendered. */
export interface StubAskArtifact {
  artifactId: string;
  versionId?: string;
  title: string;
  kind: 'html' | 'image' | 'markdown' | 'document' | 'mermaid';
  widths: ('compact' | 'wide')[];
  version: number;
  versions: number;
  openComments: number;
  history?: { version: number; versionId: string }[];
  variants: {
    key: string;
    label: string;
    thumbnails: { compact?: string; wide?: string };
  }[];
}

const artifactId = 'd0000000-0000-4000-8000-000000000031';
const wideArtifactId = 'd0000000-0000-4000-8000-000000000033';

const denseRows = Array.from({ length: 7 }, (_, row) => {
  const y = 24 + row * 22;
  return `<circle cx="22" cy="${y}" r="4" fill="${row === 3 ? '#a14c06' : '#1b7046'}"/><rect x="36" y="${y - 4}" width="${60 + (row % 3) * 18}" height="8" rx="4" fill="#d9cdb8"/><rect x="170" y="${y - 4}" width="52" height="8" rx="4" fill="#ece4d6"/>`;
}).join('');

const groupedCards = [0, 1]
  .map((group) => {
    const y = 14 + group * 84;
    return `<rect x="14" y="${y}" width="212" height="74" rx="8" fill="#fff" stroke="#d9cdb8"/><rect x="26" y="${y + 12}" width="70" height="8" rx="4" fill="#9fe0de"/><rect x="26" y="${y + 32}" width="150" height="6" rx="3" fill="#ece4d6"/><rect x="26" y="${y + 48}" width="110" height="6" rx="3" fill="#ece4d6"/>`;
  })
  .join('');

/** A made-up mockup, drawn as a picture a card can show as a thumbnail. */
class Thumbnail {
  static of(props: { key: 'A' | 'B'; width: number }): string {
    const body = props.key === 'A' ? denseRows : groupedCards;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" width="${props.width}" height="180"><rect width="240" height="180" fill="#fff"/>${body}</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
}

const reportedBy = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';

/** Questions that ask which of two mockups to build, as Mission Control announces them with their artifacts. */
export class StubAskArtifacts {
  static readonly NAMES = [
    'ask-mockups',
    'ask-mockups-revised',
    'ask-wide',
    'ask-mockups-pair',
    'ask-markup',
    'ask-unversioned',
  ] as const;

  static readonly SESSIONS = [
    {
      reportedBy,
      sessionId: 'session-ask-mockups-31',
      reporterName: 'kestrel',
      benchId: 'mac-mini',
      harness: 'claude-code',
      hue: 'teal',
      machine: 'mac-mini',
    },
    {
      reportedBy,
      sessionId: 'session-ask-wide-33',
      reporterName: 'plover',
      benchId: 'mac-mini',
      harness: 'claude-code',
      hue: 'amber',
      machine: 'mac-mini',
    },
    {
      reportedBy,
      sessionId: 'session-ask-pair-35',
      reporterName: 'wren',
      benchId: 'mac-mini',
      harness: 'claude-code',
      hue: 'teal',
      machine: 'mac-mini',
    },
    {
      reportedBy,
      sessionId: 'session-ask-markup-37',
      reporterName: 'swift',
      benchId: 'mac-mini',
      harness: 'claude-code',
      hue: 'amber',
      machine: 'mac-mini',
    },
    {
      reportedBy,
      sessionId: 'session-ask-unversioned-39',
      reporterName: 'tern',
      benchId: 'mac-mini',
      harness: 'claude-code',
      hue: 'teal',
      machine: 'mac-mini',
    },
  ] satisfies StubSession[];

  /** The items by name: the question at version 3, the same question announced again at version 4, and the wide-only one. */
  static asked() {
    const text = 'Which layout should the Benches page use?';
    const mockups = {
      sessionId: 'session-ask-mockups-31',
      id: 'b0000000-0000-4000-8000-000000000031',
      agentId: 'kestrel',
      text,
    };
    return {
      'ask-mockups': {
        ...mockups,
        asks: [StubAskArtifacts.mockups({ version: 3, openComments: 2 })],
      },
      'ask-mockups-revised': {
        ...mockups,
        asks: [StubAskArtifacts.mockups({ version: 4, openComments: 3 })],
      },
      'ask-wide': {
        sessionId: 'session-ask-wide-33',
        id: 'b0000000-0000-4000-8000-000000000033',
        agentId: 'plover',
        text,
        asks: [StubAskArtifacts.wideMockups()],
      },
      'ask-mockups-pair': {
        sessionId: 'session-ask-pair-35',
        id: 'b0000000-0000-4000-8000-000000000035',
        agentId: 'wren',
        text,
        asks: [StubAskArtifacts.mockupsPair()],
      },
      'ask-markup': {
        sessionId: 'session-ask-markup-37',
        id: 'b0000000-0000-4000-8000-000000000037',
        agentId: 'swift',
        text,
        asks: [StubAskArtifacts.markup()],
      },
      'ask-unversioned': {
        sessionId: 'session-ask-unversioned-39',
        id: 'b0000000-0000-4000-8000-000000000039',
        agentId: 'tern',
        text,
        asks: [StubAskArtifacts.unversioned()],
      },
    };
  }

  /** The mockup choice as an older Mission Control sends it, without the id of the version to load. */
  static unversioned(): StubAskBody {
    const mockups = StubAskArtifacts.mockups({ version: 1, openComments: 0 });
    return {
      ...mockups,
      questionId: 'c0000000-0000-4000-8000-000000000040',
      artifacts: (mockups.artifacts ?? []).map(
        ({ versionId: _versionId, ...artifact }) => artifact,
      ),
    };
  }

  /** A question with no option that picks a variant, about an HTML mockup to mark up, so the sheet shows its Comment mode. */
  static markup(): StubAskBody {
    const markupArtifactId = 'd0000000-0000-4000-8000-000000000037';
    return {
      context: 'Mark up the mockup where it needs work.',
      questions: [
        {
          question: 'What should change in this mockup?',
          header: 'Markup',
          multiSelect: false,
          options: [],
        },
      ],
      blocking: true,
      questionId: 'c0000000-0000-4000-8000-000000000038',
      artifacts: [
        StubAskArtifacts.artifact({
          artifactId: markupArtifactId,
          width: 'compact',
          version: 1,
          openComments: 0,
        }),
      ],
    };
  }

  /** The mockup choice followed by a second question with no artifact, so keys 1 to 4 have two questions to go to. */
  static mockupsPair(): StubAskBody {
    const mockups = StubAskArtifacts.mockups({ version: 1, openComments: 0 });
    return {
      ...mockups,
      questionId: 'c0000000-0000-4000-8000-000000000036',
      questions: [
        ...mockups.questions,
        {
          question: 'Ship it this week?',
          header: 'Timing',
          multiSelect: false,
          options: [{ label: 'This week' }, { label: 'Next week' }],
        },
      ],
    };
  }

  /** A Choose question with a compact artifact of two variants. */
  static mockups(props: {
    version: number;
    openComments: number;
  }): StubAskBody {
    return {
      ...StubAskArtifacts.question({
        questionId: 'c0000000-0000-4000-8000-000000000032',
        artifactId,
      }),
      artifacts: [
        StubAskArtifacts.artifact({
          artifactId,
          width: 'compact',
          ...props,
        }),
      ],
    };
  }

  /** The same question, with an artifact only designed for the wide width. */
  static wideMockups(): StubAskBody {
    return {
      ...StubAskArtifacts.question({
        questionId: 'c0000000-0000-4000-8000-000000000034',
        artifactId: wideArtifactId,
      }),
      artifacts: [
        StubAskArtifacts.artifact({
          artifactId: wideArtifactId,
          width: 'wide',
          version: 1,
          openComments: 0,
        }),
      ],
    };
  }

  private static question(props: {
    questionId: string;
    artifactId: string;
  }): StubAskBody {
    return {
      context: 'Two mockups for the sessions list. Tell me which to build.',
      links: { repository: 'dash', ticket: '#222' },
      questions: [
        {
          question: 'Which layout should the Benches page use?',
          header: 'Layout',
          multiSelect: false,
          options: [
            {
              label: 'Dense table',
              variant: { artifactId: props.artifactId, key: 'A' },
            },
            {
              label: 'Grouped by bench',
              variant: { artifactId: props.artifactId, key: 'B' },
            },
          ],
          recommended: 'Dense table',
        },
      ],
      blocking: true,
      questionId: props.questionId,
    };
  }

  private static artifact(props: {
    artifactId: string;
    width: 'compact' | 'wide';
    version: number;
    openComments: number;
  }): StubAskArtifact {
    const pictureWidth = props.width === 'wide' ? 320 : 240;
    const tail = `${props.width === 'wide' ? '1' : '0'}${String(props.version).padStart(2, '0')}`;
    return {
      artifactId: props.artifactId,
      versionId: `e0000000-0000-4000-8000-${tail.padStart(12, '0')}`,
      title: 'Benches layout',
      kind: 'html',
      widths: [props.width],
      version: props.version,
      versions: props.version,
      openComments: props.openComments,
      variants: [
        { key: 'A', label: 'Dense table' },
        { key: 'B', label: 'Grouped by bench' },
      ].map((variant) => ({
        ...variant,
        thumbnails: {
          [props.width]: Thumbnail.of({
            key: variant.key === 'A' ? 'A' : 'B',
            width: pictureWidth,
          }),
        },
      })),
    };
  }
}
