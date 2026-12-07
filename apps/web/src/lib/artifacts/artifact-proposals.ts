import {
  ArtifactVariantChoices,
  type ArtifactVariantRef,
} from '#lib/artifacts/artifact-variant-choices.ts';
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

  /** Picks the option that stands for the variant, as “Choose this” on a frame proposes it. Returns whether the ask has one; a variant no option stands for changes nothing. */
  static pickVariant(props: {
    ask: NeedsYouAsk;
    draft: QuestionDraft;
    ref: ArtifactVariantRef;
  }): boolean {
    const choice = ArtifactVariantChoices.find(props.ask, props.ref);
    if (choice === null) return false;
    if (!props.draft.picked(choice.block).includes(choice.option)) {
      props.draft.pick(choice.block, choice.option);
    }
    return true;
  }

  /** Puts `text` in the free-text reply of the first question, opening it when it was closed. Text the person typed is never overwritten: the reply is filled only when it is empty or still holds `previous`, the note proposed before. Returns whether it filled the reply. */
  static note(props: {
    draft: QuestionDraft;
    text: string;
    previous: string | null;
  }): boolean {
    const { draft } = props;
    const typed = draft.otherOpen(0) ? draft.otherText(0) : '';
    if (typed.trim() !== '' && typed !== props.previous) return false;
    if (!draft.otherOpen(0)) draft.toggleOther(0);
    draft.typeOther(0, props.text);
    return true;
  }
}
