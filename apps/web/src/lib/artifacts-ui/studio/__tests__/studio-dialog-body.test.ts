import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
import { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
import { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
import { StudioThreads } from '#lib/artifacts/studio/studio-threads.ts';
import { StudioViewModel } from '#lib/artifacts/studio/studio-view-model.ts';
import { first } from '#lib/artifacts/studio/__tests__/support/comment-samples.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';
import { LiveQuestionClosings } from '#lib/questions/answering/closing/live-question-closings.ts';
import { MissingStudioSampleError } from '#lib/artifacts-ui/studio/__tests__/support/missing-studio-sample-error.ts';
import StudioDialogBodyHarness from '#lib/artifacts-ui/studio/__tests__/support/StudioDialogBodyHarness.svelte';
import StudioStage from '#lib/artifacts-ui/studio/StudioStage.svelte';

const cards = NeedsYouItemKinds.openQuestions(
  SampleNeedsYouItems.questionWithArtifacts({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    openedAt: '2026-12-06T09:00:00Z',
  }),
);
const [card] = cards;
const artifact = card?.ask.artifacts?.[0];
if (card === undefined || artifact === undefined) {
  throw new MissingStudioSampleError(
    `Got ${cards.length} questions with no artifact, wanted one that shows an artifact.`,
  );
}

class Drawing {
  static readonly ignore = (): void => {};

  static body(): string {
    const closings = new LiveQuestionClosings({
      stream: { subscribe: () => () => {} },
    });
    const request = {
      questionId: card!.ask.questionId,
      artifactId: artifact!.artifactId,
      variantKey: 'A',
    };
    return render(StudioDialogBodyHarness, {
      props: { request, cards, closings },
    }).body;
  }

  static pickingStage(onclosedialog?: () => void): string {
    const commenting = new CommentPickerSvelte();
    commenting.toggle();
    const model = StudioViewModel.of({
      ask: card!.ask,
      artifact: artifact!,
      view: StudioViewModel.COMPARE,
      width: null,
      viewing: null,
    });
    return render(StudioStage, {
      props: {
        model: { ...model, frames: [] },
        artifactId: artifact!.artifactId,
        artifactTitle: artifact!.title,
        agent: 'juniper',
        comments: [],
        commenting,
        passages: new PassageCommentSvelte(),
        posting: false,
        postFailed: false,
        onpostcomment: async () => true,
        onpostpassage: async () => true,
        updatedTo: null,
        onselect: Drawing.ignore,
        oncomment: Drawing.ignore,
        onchoose: Drawing.ignore,
        onlatest: Drawing.ignore,
        onclosedialog,
      },
    }).body;
  }
}

describe('StudioDialogBody', () => {
  it('shows the artifact, the comments rail, the option buttons and Close', () => {
    const html = Drawing.body();

    expect(html).toContain('data-part="studio-stage"');
    expect(html).toContain('data-part="studio-rail"');
    expect(html).toContain('Comments · 0');
    expect(html).toContain('data-part="studio-decision-option"');
    expect(html).toContain('data-part="studio-close"');
    expect(html).not.toContain('href="/"');
  });

  it('titles the dialog with the question it holds', () => {
    const title = QuestionMarkdown.summary(card!.ask.questions[0]!.question);

    expect(title).not.toBe('');
    expect(Drawing.body()).toContain(`class="title`);
    expect(Drawing.body()).toContain(title);
  });
});

describe('StudioStage while picking', () => {
  it('says how to pick on Studio’s own page, and nothing in a dialog', () => {
    expect(Drawing.pickingStage()).toContain(ArtifactsWording.PICKER_ON);
    expect(Drawing.pickingStage(Drawing.ignore)).not.toContain('picker-bar');
  });
});

describe('a waiting comment in the dialog', () => {
  it('says where it went and nothing about what comes next', () => {
    const [thread] = StudioThreads.of({
      comments: [first],
      artifactId: first.artifactId,
      variants: [],
      agent: 'juniper',
      inDialog: true,
      shownVersion: first.version,
      detached: new Set<number>(),
    });

    expect(thread).toMatchObject({ status: 'Sent to juniper', detail: null });
  });
});
