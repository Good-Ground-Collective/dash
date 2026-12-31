import { StubAskArtifacts } from './stub-ask-artifacts.ts';
import type { StubSession } from './needs-you-items.ts';
import type { StubAskBody } from './stub-ask-dating.ts';

const reportedBy = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';
const artifactId = 'd0000000-0000-4000-8000-000000000041';
const secondArtifactId = 'd0000000-0000-4000-8000-000000000043';

/** The mockup question Studio shows: both widths, every earlier version listed, and the id of each version a frame loads. */
export class StubAskStudio {
  static readonly NAMES = [
    'ask-studio',
    'ask-studio-revised',
    'ask-studio-two',
    'ask-studio-single',
    'ask-studio-document',
    'ask-studio-blank-variant',
  ] as const;

  static readonly SECOND_ARTIFACT_ID = secondArtifactId;

  static readonly QUESTION_ID = 'c0000000-0000-4000-8000-000000000042';

  static readonly SESSIONS = [
    {
      reportedBy,
      sessionId: 'session-ask-studio-41',
      reporterName: 'juniper',
      benchId: 'mac-mini',
      harness: 'claude-code',
      hue: 'violet',
      machine: 'mac-mini',
    },
  ] satisfies StubSession[];

  /** The question at version 3, and the same question announced again at version 4. */
  static asked() {
    const asked = {
      sessionId: 'session-ask-studio-41',
      id: 'b0000000-0000-4000-8000-000000000041',
      agentId: 'juniper',
      text: 'Which layout should the Benches page use?',
    };
    return {
      'ask-studio': {
        ...asked,
        asks: [StubAskStudio.question({ version: 3, openComments: 2 })],
      },
      'ask-studio-revised': {
        ...asked,
        asks: [StubAskStudio.question({ version: 4, openComments: 3 })],
      },
      'ask-studio-two': {
        ...asked,
        asks: [StubAskStudio.twoArtifacts()],
      },
      'ask-studio-single': {
        ...asked,
        asks: [StubAskStudio.singleVariant()],
      },
      'ask-studio-document': {
        ...asked,
        asks: [StubAskStudio.document()],
      },
      'ask-studio-blank-variant': {
        ...asked,
        asks: [StubAskStudio.blankVariant()],
      },
    };
  }

  /** The id of a version of the artifact, which its frame loads. */
  static versionId(version: number): string {
    return `e0000000-0000-4000-8000-0000000004${String(version).padStart(2, '0')}`;
  }

  /** The question carrying a second artifact after the first, with its own title and version, so a link can name either. */
  static twoArtifacts(): StubAskBody {
    const question = StubAskStudio.question({ version: 3, openComments: 0 });
    const [first] = question.artifacts ?? [];
    if (first === undefined) return question;
    return {
      ...question,
      artifacts: [
        first,
        {
          ...first,
          artifactId: secondArtifactId,
          title: 'Sessions empty state',
          version: 1,
          versions: 1,
          versionId: 'e0000000-0000-4000-8000-000000000431',
          history: [
            { version: 1, versionId: 'e0000000-0000-4000-8000-000000000431' },
          ],
        },
      ],
    };
  }

  /** The question whose artifact has only variant A, so it is reviewed directly. */
  static singleVariant(): StubAskBody {
    const question = StubAskStudio.question({ version: 3, openComments: 0 });
    return {
      ...question,
      questions: question.questions.map((entry) => ({
        ...entry,
        options: entry.options.filter(
          (option) =>
            option.variant === undefined || option.variant.key === 'A',
        ),
      })),
      artifacts: (question.artifacts ?? []).map((artifact) => ({
        ...artifact,
        variants: artifact.variants.filter((variant) => variant.key === 'A'),
      })),
    };
  }

  /** The question whose second variant has an empty key, which no frame address can be built from. */
  static blankVariant(): StubAskBody {
    const question = StubAskStudio.question({ version: 3, openComments: 0 });
    return {
      ...question,
      artifacts: (question.artifacts ?? []).map((artifact) => ({
        ...artifact,
        variants: artifact.variants.map((variant) =>
          variant.key === 'B' ? { ...variant, key: '' } : variant,
        ),
      })),
    };
  }

  /** The question whose one artifact is a `document` with no width of its own and no variant to pick, so Studio and the phone sheet show it as a reading page. */
  static document(): StubAskBody {
    const question = StubAskStudio.question({ version: 3, openComments: 0 });
    return {
      ...question,
      questions: question.questions.map((entry) => ({
        ...entry,
        options: entry.options.filter((option) => option.variant === undefined),
      })),
      artifacts: (question.artifacts ?? []).map((artifact) => ({
        ...artifact,
        title: 'Rollout notes',
        kind: 'document',
        widths: [],
        variants: [{ key: 'reading', label: 'Plan', thumbnails: {} }],
      })),
    };
  }

  private static question(props: {
    version: number;
    openComments: number;
  }): StubAskBody {
    const mockups = StubAskArtifacts.mockups(props);
    return {
      ...mockups,
      questionId: StubAskStudio.QUESTION_ID,
      questions: mockups.questions.map((question) => ({
        ...question,
        options: question.options.map((option) =>
          option.variant === undefined
            ? option
            : { ...option, variant: { ...option.variant, artifactId } },
        ),
      })),
      artifacts: (mockups.artifacts ?? []).map((artifact) => ({
        ...artifact,
        artifactId,
        widths: ['compact', 'wide'],
        versionId: StubAskStudio.versionId(props.version),
        history: Array.from({ length: props.version }, (_, index) => ({
          version: index + 1,
          versionId: StubAskStudio.versionId(index + 1),
        })),
      })),
    };
  }
}
