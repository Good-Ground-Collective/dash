import { describe, expect, it } from 'vitest';

import { briefingInstructions } from '#src/briefing/definitions/briefing-instructions/briefing-instructions.ts';
import { BriefingRepeatTrim } from '#src/briefing/services/briefing-repeat-trim/briefing-repeat-trim.ts';

class Drafts {
  static paragraph(text: string, url: string | null = null) {
    return { segments: [{ text, url }] };
  }

  static briefing(parts: {
    opening: string;
    actions?: ReturnType<typeof Drafts.paragraph>[];
    closing: string;
  }) {
    return {
      opening: Drafts.paragraph(parts.opening),
      actions: parts.actions ?? [],
      closing: Drafts.paragraph(parts.closing),
      unknownRefs: 0,
    };
  }
}

describe('BriefingRepeatTrim', () => {
  it('drops a closing sentence the opening already said', () => {
    const trimmed = BriefingRepeatTrim.of(
      Drafts.briefing({
        opening: 'Work continues on the card. Two epics moved.',
        closing: 'Work continues on the card! The pace is steady.',
      }),
    );

    expect(trimmed.opening.segments[0]?.text).toBe(
      'Work continues on the card. Two epics moved.',
    );
    expect(trimmed.closing.segments[0]?.text).toBe('The pace is steady.');
  });

  it('drops a sentence said twice in one paragraph', () => {
    const trimmed = BriefingRepeatTrim.of(
      Drafts.briefing({
        opening: 'Nothing moved. Nothing moved. Reviews wait.',
        closing: '',
      }),
    );

    expect(trimmed.opening.segments[0]?.text).toBe(
      'Nothing moved. Reviews wait.',
    );
  });

  it('drops an action that repeats a sentence of the opening, and keeps the others', () => {
    const trimmed = BriefingRepeatTrim.of(
      Drafts.briefing({
        opening: 'A review waits for you.',
        actions: [
          Drafts.paragraph('A review waits for you.'),
          Drafts.paragraph('Answer the agent.'),
        ],
        closing: '',
      }),
    );

    expect(trimmed.actions.map(({ segments }) => segments[0]?.text)).toEqual([
      'Answer the agent.',
    ]);
  });

  it('keeps the same words about different items', () => {
    const draft = Drafts.briefing({
      opening: 'Two reviews wait.',
      actions: [
        Drafts.paragraph('Review it.', 'https://example.com/pull/1'),
        Drafts.paragraph('Review it.', 'https://example.com/pull/2'),
      ],
      closing: '',
    });

    expect(BriefingRepeatTrim.of(draft).actions).toEqual(draft.actions);
  });

  it('leaves a briefing with no repeats as it is', () => {
    const draft = Drafts.briefing({
      opening: 'One. Two.',
      actions: [Drafts.paragraph('Do it.')],
      closing: 'Soon. Maybe.',
    });

    expect(BriefingRepeatTrim.of(draft)).toEqual(draft);
  });
});

describe('briefing instructions on repeats', () => {
  it('tell the model never to repeat a sentence', () => {
    expect(briefingInstructions).toContain('Never repeat a sentence');
  });
});
