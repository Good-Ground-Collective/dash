import { z } from 'zod';

const scenarioSchema = z.enum([
  'none',
  'published',
  'commented',
  'asked-more',
  'shared-item',
]);

type ActivityScenario = z.infer<typeof scenarioSchema>;

interface ActivityStubReply {
  status: number;
  body: object;
}

/** The objective the stub's activity belongs to. */
export const activityObjectiveId = 'PVT_launch';

/** The mockups artifact the `mockups` question scenario of Needs you is about, which `commented` and `artifact-comments-changed` change. */
export const commentedArtifactId = 'd0000000-0000-4000-8000-000000000031';

/** The question that artifact is attached to, which Studio and the sheet open. */
export const mockupsQuestionId = 'c0000000-0000-4000-8000-000000000032';

/** The question and Needs you item the `published` scenario waits on, which `ask-layout` opens in the question stack. */
export const waitingQuestion = {
  questionId: 'c0000000-0000-4000-8000-000000000012',
  needsYouItemId: 'b0000000-0000-4000-8000-000000000014',
  text: 'Which layout should the Benches page use for sessions?',
};

/** The Needs you item of the `many-asks` scenario of Needs you, which carries two questions, the layout one second. */
const sharedItemId = 'b0000000-0000-4000-8000-000000000019';

const extraWaiting = {
  questionId: 'c0000000-0000-4000-8000-000000000013',
  needsYouItemId: 'b0000000-0000-4000-8000-000000000015',
  text: 'Call it .github/merge-policy.yml?',
};

const ticket = {
  label: 'acme-labs/api#41',
  url: 'https://github.com/acme-labs/api/issues/41',
};

/** A made-up screen, drawn as a picture for a thumbnail. */
class StubThumbnail {
  static of(hue: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" width="240" height="180"><rect width="240" height="180" fill="#fff"/><rect x="14" y="14" width="212" height="28" rx="8" fill="${hue}"/><rect x="14" y="58" width="150" height="8" rx="4" fill="#d9cdb8"/><rect x="14" y="76" width="190" height="8" rx="4" fill="#ece4d6"/><rect x="14" y="94" width="120" height="8" rx="4" fill="#ece4d6"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
}

/**
 * The activity `ObjectivesStub` serves over the Public launch initiative, `GET /objectives/:id/activity`. `POST /objectives/__stub/activity?name=`
 * picks `none` (the default), `published` (three artifacts, two of them open comments, one attached to the question waiting on you and one
 * to none, and that one question waiting), `commented` (the same with more open comments), `asked-more` (a second question waits) or
 * `shared-item` (the same as `published`, but the waiting question is the second of the two that the `many-asks` item carries).
 * `POST /objectives/__stub/artifact-comments-changed` publishes the `artifact.comments-changed` live event for the first artifact, and
 * `POST /objectives/__stub/question-closed` the `question.closed` one for the second question waiting, whose Needs you item stays open.
 */
export class ObjectivesActivityStub {
  private scenario: ActivityScenario = 'none';

  reset(): void {
    this.scenario = 'none';
  }

  /** The stub's answer when `url` is an activity hook or an activity read by a signed-in person, `null` for any other. */
  answer(props: {
    url: URL;
    signedIn: boolean;
    publish: (frame: { type: string; data: object }) => void;
  }): ActivityStubReply | null {
    const { url } = props;
    if (url.pathname === '/objectives/__stub/activity') {
      this.scenario = scenarioSchema.parse(url.searchParams.get('name'));
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (url.pathname === '/objectives/__stub/artifact-comments-changed') {
      props.publish({
        type: 'artifact.comments-changed',
        data: { artifactId: commentedArtifactId },
      });
      return { status: 200, body: { published: true } };
    }
    if (url.pathname === '/objectives/__stub/question-closed') {
      props.publish({
        type: 'question.closed',
        data: {
          questionId: extraWaiting.questionId,
          sessionId: 'session-1',
          needsYouItemId: extraWaiting.needsYouItemId,
          reason: null,
          outcome: 'withdrawn',
          answeredIn: null,
        },
      });
      return { status: 200, body: { published: true } };
    }
    const read = /^\/objectives\/(?<id>[^/]+)\/activity$/u.exec(url.pathname);
    if (read?.groups?.['id'] === undefined || !props.signedIn) return null;
    return {
      status: 200,
      body:
        read.groups['id'] === activityObjectiveId
          ? this.activity()
          : { artifacts: [], waiting: [] },
    };
  }

  private activity() {
    if (this.scenario === 'none') return { artifacts: [], waiting: [] };
    const commented = this.scenario === 'commented';
    return {
      artifacts: [
        {
          artifactId: commentedArtifactId,
          title: 'Sessions list mockups',
          kind: 'html',
          agent: 'otter',
          ticket,
          version: 3,
          openComments: commented ? 4 : 2,
          thumbnailUrl: StubThumbnail.of('#9fe0de'),
          variantKey: 'A',
          widths: ['compact', 'wide'],
          questionId: mockupsQuestionId,
          updatedAt: '2026-12-05T10:30:00.000Z',
        },
        {
          artifactId: 'e0000000-0000-4000-8000-000000000002',
          title: 'Passkey prompt states',
          kind: 'html',
          agent: 'heron',
          ticket: {
            label: 'acme-labs/api#42',
            url: 'https://github.com/acme-labs/api/issues/42',
          },
          version: 1,
          openComments: 0,
          thumbnailUrl: StubThumbnail.of('#f2c6a0'),
          variantKey: 'A',
          widths: ['wide'],
          questionId: extraWaiting.questionId,
          updatedAt: '2026-12-05T09:30:00.000Z',
        },
        {
          artifactId: 'e0000000-0000-4000-8000-000000000003',
          title: 'Empty inbox sketch',
          kind: 'image',
          agent: 'kestrel',
          ticket,
          version: 2,
          openComments: 1,
          thumbnailUrl: null,
          variantKey: 'A',
          widths: ['compact', 'wide'],
          questionId: null,
          updatedAt: '2026-12-05T08:30:00.000Z',
        },
      ],
      waiting: this.waiting(),
    };
  }

  private waiting() {
    const asked = (props: typeof waitingQuestion, agent: string) => ({
      questionId: props.questionId,
      needsYouItemId: props.needsYouItemId,
      question: props.text,
      agent,
      ticket,
    });
    if (this.scenario === 'shared-item') {
      return [
        asked({ ...waitingQuestion, needsYouItemId: sharedItemId }, 'finch'),
      ];
    }
    const waiting = [asked(waitingQuestion, 'otter')];
    return this.scenario === 'asked-more'
      ? [asked(extraWaiting, 'heron'), ...waiting]
      : waiting;
  }
}
