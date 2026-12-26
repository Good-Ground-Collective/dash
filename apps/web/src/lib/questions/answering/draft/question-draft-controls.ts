import { tick } from 'svelte';
import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';

/** The part of a key press that decides whether it picks an option. A `KeyboardEvent` is one. */
export interface OptionKeyPress {
  readonly key: string;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly defaultPrevented: boolean;
  readonly target: unknown;
  preventDefault(): void;
}

const optionKeys = ['1', '2', '3', '4'];

/**
 * What every place that answers a question with a draft does the same way: the keys 1 to 4, the
 * free-text field taking focus, and which question holds focus.
 */
export class QuestionDraftControls {
  /** Whether the key press belongs to the page or the field it came from, not to picking an option: it carries a modifier, or it was typed in a field. */
  static keepsKeysForItself(event: OptionKeyPress): boolean {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
      return true;
    return (
      event.target instanceof Element &&
      event.target.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
      ) !== null
    );
  }

  /** Picks the option the key 1 to 4 names for the question the keys go to. Returns whether it picked, in which case the event is cancelled. Does nothing while `locked`. */
  static pickByKey(props: {
    event: OptionKeyPress;
    draft: QuestionDraft;
    locked: boolean;
  }): boolean {
    const { event, draft } = props;
    if (
      props.locked ||
      event.defaultPrevented ||
      QuestionDraftControls.keepsKeysForItself(event)
    ) {
      return false;
    }
    const position = optionKeys.indexOf(event.key);
    if (position === -1) return false;
    draft.pick(draft.keyTarget, position);
    event.preventDefault();
    return true;
  }

  /**
   * Opens or closes free text for the question, moving focus to its field once it is open.
   */
  static async toggleOther(props: {
    draft: QuestionDraft;
    block: number;
    field: () => HTMLTextAreaElement | undefined;
  }): Promise<void> {
    props.draft.toggleOther(props.block);
    await tick();
    if (props.draft.otherOpen(props.block)) props.field()?.focus();
  }

  /** Forgets which question holds focus once focus has left all of `event.currentTarget`. */
  static leaveFocus(props: {
    event: FocusEvent & { currentTarget: HTMLElement };
    draft: QuestionDraft;
  }): void {
    const next = props.event.relatedTarget;
    if (next instanceof Node && props.event.currentTarget.contains(next)) {
      return;
    }
    props.draft.focus(null);
  }
}
