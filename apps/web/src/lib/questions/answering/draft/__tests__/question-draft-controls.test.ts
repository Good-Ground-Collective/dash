import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';
import {
  QuestionDraftControls,
  type OptionKeyPress,
} from '#lib/questions/answering/draft/question-draft-controls.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';

class FakeElement {
  constructor(private readonly props: { tag: string }) {}

  closest(selector: string): FakeElement | null {
    return selector.split(',').some((part) => part.trim() === this.props.tag)
      ? this
      : null;
  }
}

class FakeKeyPress implements OptionKeyPress {
  defaultPrevented = false;
  readonly key: string;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly target: FakeElement | null;

  constructor(props: {
    key: string;
    tag?: string;
    modifier?: 'altKey' | 'metaKey' | 'ctrlKey' | 'shiftKey';
  }) {
    this.key = props.key;
    this.target =
      props.tag === undefined ? null : new FakeElement({ tag: props.tag });
    this.altKey = props.modifier === 'altKey';
    this.metaKey = props.modifier === 'metaKey';
    this.ctrlKey = props.modifier === 'ctrlKey';
    this.shiftKey = props.modifier === 'shiftKey';
  }

  preventDefault(): void {
    this.defaultPrevented = true;
  }
}

class Drafts {
  static of(): QuestionDraftSvelte {
    return new QuestionDraftSvelte({ ask: Asking.card().ask });
  }
}

beforeAll(() => {
  vi.stubGlobal('Element', FakeElement);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('QuestionDraftControls.pickByKey', () => {
  it('picks the option a bare digit names', () => {
    const draft = Drafts.of();
    const event = new FakeKeyPress({ key: '2' });

    const picked = QuestionDraftControls.pickByKey({
      event,
      draft,
      locked: false,
    });

    expect(picked).toBe(true);
    expect(draft.picked(0)).toEqual([1]);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each(['input', 'textarea'])(
    'leaves a digit typed in a %s alone',
    (tag) => {
      const draft = Drafts.of();

      const picked = QuestionDraftControls.pickByKey({
        event: new FakeKeyPress({ key: '2', tag }),
        draft,
        locked: false,
      });

      expect(picked).toBe(false);
      expect(draft.picked(0)).toEqual([]);
    },
  );

  it.each(['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const)(
    'leaves a digit pressed with %s alone',
    (modifier) => {
      const draft = Drafts.of();

      const picked = QuestionDraftControls.pickByKey({
        event: new FakeKeyPress({ key: '1', modifier }),
        draft,
        locked: false,
      });

      expect(picked).toBe(false);
      expect(draft.picked(0)).toEqual([]);
    },
  );

  it('ignores a digit while the answer is locked and any other key', () => {
    const draft = Drafts.of();

    expect(
      QuestionDraftControls.pickByKey({
        event: new FakeKeyPress({ key: '1' }),
        draft,
        locked: true,
      }),
    ).toBe(false);
    expect(
      QuestionDraftControls.pickByKey({
        event: new FakeKeyPress({ key: 'a' }),
        draft,
        locked: false,
      }),
    ).toBe(false);
    expect(draft.picked(0)).toEqual([]);
  });
});
