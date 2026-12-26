import { describe, expect, it } from 'vitest';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';

class Drafts {
  static fresh(): QuestionDraftSvelte {
    return new QuestionDraftSvelte({ ask: Asking.card().ask });
  }
}

describe('QuestionDraftSvelte building the answer', () => {
  it('sends the label of the single choice and the labels toggled on, in option order', () => {
    const answering = Drafts.fresh();

    answering.pick(0, 1);
    answering.pick(1, 3);
    answering.pick(1, 0);

    expect(answering.answers()).toEqual([
      { selected: ['Grouped by bench'] },
      { selected: ['Tool', 'Started'] },
    ]);
  });

  it('swaps a single choice for the next pick and toggles a multiSelect pick off', () => {
    const answering = Drafts.fresh();

    answering.pick(0, 0);
    answering.pick(0, 1);
    answering.pick(1, 2);
    answering.pick(1, 2);

    expect(answering.picked(0)).toEqual([1]);
    expect(answering.picked(1)).toEqual([]);
  });

  it('names an option by its place, so repeated labels stay apart', () => {
    const answering = new QuestionDraftSvelte({
      ask: Asking.card({
        questions: [
          {
            question: 'Which one?',
            header: 'One',
            multiSelect: false,
            options: [{ label: 'Same' }, { label: 'Same' }],
          },
        ],
      }).ask,
    });

    answering.pick(0, 1);

    expect(answering.picked(0)).toEqual([1]);
  });

  it('ignores a pick no option stands behind', () => {
    const answering = Drafts.fresh();

    answering.pick(0, 7);
    answering.pick(5, 0);

    expect(answering.picked(0)).toEqual([]);
  });
});

describe('QuestionDraftSvelte choosing with a note', () => {
  it('sends the single choice with the note beside it, and no other when the note is blank', () => {
    const answering = Drafts.fresh();

    answering.choose({ block: 0, option: 1, note: 'Rename the column' });
    const [first] = answering.answers();
    expect(first?.selected).toHaveLength(1);
    expect(first?.other).toBe('Rename the column');

    answering.choose({ block: 0, option: 0, note: '   ' });
    expect(answering.answers()[0]?.other).toBeUndefined();
  });
});

describe('QuestionDraftSvelte typing under free text', () => {
  it('sends the typed text as other, trimmed, instead of a single pick', () => {
    const answering = Drafts.fresh();
    answering.pick(0, 0);

    answering.toggleOther(0);
    answering.typeOther(0, '  A list grouped by owner.  ');

    expect(answering.answers()[0]).toEqual({
      selected: [],
      other: 'A list grouped by owner.',
    });
  });

  it('sends the typed text beside the labels of a multiSelect question', () => {
    const answering = Drafts.fresh();
    answering.pick(1, 0);

    answering.toggleOther(1);
    answering.typeOther(1, 'Owner');

    expect(answering.answers()[1]).toEqual({
      selected: ['Tool'],
      other: 'Owner',
    });
  });

  it('drops the text when a single choice is picked after it or the field is closed', () => {
    const answering = Drafts.fresh();
    answering.toggleOther(0);
    answering.typeOther(0, 'Something else');

    answering.pick(0, 0);

    expect(answering.otherOpen(0)).toBe(false);
    expect(answering.answers()[0]).toEqual({ selected: ['Dense table'] });
  });

  it('leaves out other when the field holds only spaces', () => {
    const answering = Drafts.fresh();
    answering.pick(1, 1);
    answering.toggleOther(1);
    answering.typeOther(1, '   ');

    expect(answering.answers()[1]).toEqual({ selected: ['Branch'] });
  });

  it('keeps the text to what Mission Control takes', () => {
    const answering = Drafts.fresh();
    answering.toggleOther(0);

    answering.typeOther(0, 'x'.repeat(4100));

    expect(answering.otherText(0)).toHaveLength(4000);
  });
});

describe('QuestionDraftSvelte completeness', () => {
  it('is complete only once every question has a pick or typed text', () => {
    const answering = Drafts.fresh();
    expect(answering.complete).toBe(false);

    answering.pick(0, 0);
    expect(answering.complete).toBe(false);

    answering.toggleOther(1);
    expect(answering.complete).toBe(false);

    answering.typeOther(1, 'All of them');
    expect(answering.complete).toBe(true);
  });

  it('summarises the picks, or what is still missing', () => {
    const answering = Drafts.fresh();
    expect(answering.summary).toBe('Answer both questions to send');

    answering.pick(0, 0);
    expect(answering.summary).toBe('Still to answer: Columns');

    answering.pick(1, 0);
    answering.pick(1, 3);
    expect(answering.summary).toBe('Dense table · Tool, Started');
  });
});

describe('QuestionDraftSvelte keys', () => {
  it('aims the keys at the question that holds focus, else the first still unanswered', () => {
    const answering = Drafts.fresh();
    expect(answering.keyTarget).toBe(0);

    answering.pick(0, 0);
    expect(answering.keyTarget).toBe(1);

    answering.focus(0);
    expect(answering.keyTarget).toBe(0);

    answering.focus(null);
    expect(answering.keyTarget).toBe(1);
  });
});

describe('QuestionDraftSvelte sending', () => {
  it('stays pending while a send is on its way or waiting on Retry', () => {
    const answering = Drafts.fresh();
    expect(answering.pending).toBe(false);

    answering.beginSend();
    expect(answering.sendState).toBe('sending');
    expect(answering.pending).toBe(true);

    answering.failSend();
    expect(answering.sendState).toBe('failed');
    expect(answering.pending).toBe(true);

    answering.endSend();
    expect(answering.pending).toBe(false);
  });
});

describe('QuestionDraftSvelte on a permission ask', () => {
  const permission = Asking.permission({ expiresAt: new Date('2030-01-01') });

  class Deciding {
    static fresh(): QuestionDraftSvelte {
      return new QuestionDraftSvelte({ ask: permission.ask });
    }
  }

  it('is not complete, and has nothing to send, until the person chose', () => {
    const deciding = Deciding.fresh();

    expect(deciding.complete).toBe(false);
    expect(deciding.decision).toBeNull();
    expect(deciding.choice).toBeNull();
    expect(deciding.answers()).toEqual([]);
  });

  it('sends allow with no note, whatever was typed before', () => {
    const deciding = Deciding.fresh();
    deciding.decide('deny');
    deciding.typeNote('No.');

    deciding.decide('allow');

    expect(deciding.complete).toBe(true);
    expect(deciding.decision).toEqual({ behavior: 'allow' });
    expect(deciding.note).toBe('');
  });

  it('sends deny with the trimmed note, or without one when it is blank', () => {
    const deciding = Deciding.fresh();
    deciding.decide('deny');
    expect(deciding.decision).toEqual({ behavior: 'deny' });

    deciding.typeNote('  Use staging.  ');
    expect(deciding.decision).toEqual({
      behavior: 'deny',
      note: 'Use staging.',
    });

    deciding.typeNote('   ');
    expect(deciding.decision).toEqual({ behavior: 'deny' });
  });

  it('takes the choice back, and cuts a note at the limit', () => {
    const deciding = Deciding.fresh();
    deciding.decide('deny');
    deciding.typeNote('x'.repeat(5000));
    expect(deciding.note).toHaveLength(4000);

    deciding.decide(null);

    expect(deciding.choice).toBeNull();
    expect(deciding.decision).toBeNull();
  });

  it('gives a question no decision, however it is asked', () => {
    const asking = Drafts.fresh();

    asking.decide('allow');

    expect(asking.decision).toBeNull();
    expect(asking.choice).toBeNull();
    expect(asking.complete).toBe(false);
  });
});
