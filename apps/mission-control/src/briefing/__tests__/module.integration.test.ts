import { describe, expect, it } from 'vitest';

import {
  briefingDraft as draft,
  BriefingDrafts,
  BriefingWriterHarness as Harness,
} from '#src/briefing/__tests__/support/briefing-writer-harness.ts';
import { SampleSnapshot } from '#src/briefing/__tests__/support/sample-snapshot.ts';
import { BriefingSentences } from '#src/briefing/services/briefing-sentences/briefing-sentences.ts';

describe('Writing a briefing whose segments lack spaces', () => {
  it('counts three sentence segments written without spaces as three sentences', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({
      draft: {
        ...draft,
        opening: {
          segments: [
            { text: 'Two reviews wait for you.', ref: 'rv1' },
            { text: 'The failed CI run is recorded here.', ref: 'run1' },
            { text: 'The agent is still working.', ref: 'ag1' },
          ],
        },
      },
    });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(BriefingSentences.count(written.opening.segments)).toBe(3);
    expect(BriefingDrafts.joined(written.opening)).toBe(
      'Two reviews wait for you. The failed CI run is recorded here. The agent is still working.',
    );
  });

  it('spaces a mid-sentence link and leaves no space before closing punctuation', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({
      draft: {
        ...draft,
        opening: {
          segments: [
            { text: 'Review', ref: null },
            { text: 'the card', ref: 'pr1' },
            { text: ' today.', ref: null },
            { text: 'Merged ', ref: null },
            { text: 'the goal', ref: 'o1' },
            { text: '.', ref: null },
          ],
        },
      },
    });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(BriefingDrafts.joined(written.opening)).toBe(
      'Review the card today. Merged the goal.',
    );
  });
});

describe('Writing a briefing of any length', () => {
  it('trims an opening and a closing to three sentences, actions to one, and the list to three', async () => {
    const harness = new Harness();
    const twoSentences = (action: string) =>
      BriefingDrafts.sentences(`Do ${action}.`, `Then ${action} again.`);
    harness.fake.replyWithDraft({
      draft: {
        opening: BriefingDrafts.sentences('A.', 'B.', 'C.', 'D.'),
        actions: ['one', 'two', 'three', 'four'].map(twoSentences),
        closing: BriefingDrafts.sentences('E.', 'F.', 'G.', 'H.'),
      },
    });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(BriefingSentences.count(written.opening.segments)).toBe(3);
    expect(BriefingSentences.count(written.closing.segments)).toBe(3);
    expect(written.actions).toHaveLength(3);
    for (const action of written.actions) {
      expect(BriefingSentences.count(action.segments)).toBe(1);
    }
  });

  it('allows no actions when nothing needs the owner', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({ draft: { ...draft, actions: [] } });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(written.actions).toEqual([]);
  });
});

describe('Writing a briefing that needs cleanup', () => {
  it('says a sentence once, though the model repeats it in the closing', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({
      draft: {
        ...draft,
        closing: {
          segments: [
            {
              text: 'The card is up for review. Check back soon.',
              ref: null,
            },
          ],
        },
      },
    });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(written.closing.segments).toEqual([
      { text: 'Check back soon.', url: null },
    ]);
  });

  it('drops an action that is empty after cleanup', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({
      draft: {
        ...draft,
        actions: [
          BriefingDrafts.sentences('pr1 '),
          ...draft.actions,
          { segments: [{ text: '   ', ref: null }] },
        ],
      },
    });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(written.actions).toHaveLength(1);
  });

  it('drops a closing that is empty after cleanup', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({
      draft: { ...draft, closing: BriefingDrafts.sentences('rv1', '  ') },
    });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(written.closing.segments).toEqual([]);
  });

  it('fails with the spend when the opening has no usable text', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({
      draft: { ...draft, opening: BriefingDrafts.sentences('rv1', '   ') },
    });

    const error = await harness.failure();

    expect(error.reason).toBe('noOpening');
    expect(error.message).toBe('The model’s draft had no opening.');
    expect(error.costMicroUsd).toBeGreaterThan(0);
  });
});

describe('OpenAiBriefingWriter closing', () => {
  const clearPaceMarker = 'Wire the card';

  const thinPaceSnapshot = () => {
    const clear = SampleSnapshot.build();
    return {
      ...clear,
      sinceLastBriefing: {
        ...clear.sinceLastBriefing,
        totals: {
          initiativesClosed: 0,
          epicsClosed: 0,
          epicsStarted: 0,
          epicsProgressed: 0,
          ticketsClosed: 0,
          pullRequestsMerged: 0,
        },
        changes: [],
      },
    };
  };

  it('returns no closing when the thin-pace snapshot has no concrete projection', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({
      draft: { ...draft, closing: { segments: [] } },
    });

    const written = await harness.writer.write(thinPaceSnapshot());

    expect(harness.fake.requests[0]?.input).not.toContain(clearPaceMarker);
    expect(written.closing.segments).toEqual([]);
    expect(written.opening.segments.length).toBeGreaterThan(0);
  });

  it('returns the closing when the snapshot shows a clear pace', async () => {
    const harness = new Harness();
    harness.fake.replyWithDraft({ draft });

    const written = await harness.writer.write(SampleSnapshot.build());

    expect(harness.fake.requests[0]?.input).toContain(clearPaceMarker);
    expect(written.closing.segments).toEqual([
      {
        text: 'At this rate the card should reach verification by the next update.',
        url: null,
      },
    ]);
  });
});
