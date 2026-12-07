import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';

/** What an artifact's frame proposes, applied to the controls Dash draws. A proposal only fills the draft in; the person sends it from Dash. */
export class ArtifactProposals {
  /** Picks the first option labelled `optionLabel`. Returns whether the ask has one; a label it doesn't know changes nothing. */
  static pick(props: {
    ask: NeedsYouAsk;
    draft: QuestionDraft;
    optionLabel: string;
  }): boolean {
    for (const [block, question] of props.ask.questions.entries()) {
      const option = question.options.findIndex(
        (candidate) => candidate.label === props.optionLabel,
      );
      if (option === -1) continue;
      if (!props.draft.picked(block).includes(option)) {
        props.draft.pick(block, option);
      }
      return true;
    }
    return false;
  }

  /** Puts `text` in the free-text reply of the first question, opening it when it was closed. */
  static note(props: { draft: QuestionDraft; text: string }): void {
    if (!props.draft.otherOpen(0)) props.draft.toggleOther(0);
    props.draft.typeOther(0, props.text);
  }
}
