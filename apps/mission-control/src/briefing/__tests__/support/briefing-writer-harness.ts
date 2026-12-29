import { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import { SampleSnapshot } from '#src/briefing/__tests__/support/sample-snapshot.ts';
import { BriefingWriteFailedError } from '#src/briefing/errors.ts';
import { OpenAiBriefingWriter } from '#src/briefing/services/briefing-writer/briefing-writer.ts';

export const settings = { maxOutputTokens: 4000 };

export const briefingModel = {
  model: 'gpt-test',
  prices: {
    inputUsdPerMTok: 0.1,
    cachedInputUsdPerMTok: 0.01,
    outputUsdPerMTok: 0.5,
  },
};

export const briefingDraft = {
  opening: {
    segments: [
      { text: 'Your briefing work is ', ref: null },
      { text: 'due on the 1st', ref: 'o1' },
      { text: '. The card is up for review.', ref: null },
    ],
  },
  actions: [
    {
      segments: [
        { text: 'Review ', ref: null },
        { text: 'the card', ref: 'pr1' },
        { text: '.', ref: null },
      ],
    },
  ],
  closing: {
    segments: [
      {
        text: 'At this rate the card should reach verification by the next update.',
        ref: null,
      },
    ],
  },
};

export class BriefingWriterHarness {
  readonly fake = new FakeOpenAi();
  readonly writer = new OpenAiBriefingWriter({
    client: this.fake.client(),
    settings,
  });

  write(snapshot = SampleSnapshot.build()) {
    return this.writer.write(snapshot, briefingModel);
  }

  async failure(): Promise<BriefingWriteFailedError> {
    try {
      await this.write();
    } catch (error) {
      if (error instanceof BriefingWriteFailedError) return error;
      throw error;
    }
    throw new Error('Expected the write to fail');
  }
}

/** Drafts built from plain sentences, and the text the written paragraphs read as. */
export class BriefingDrafts {
  static sentences(...texts: string[]) {
    return { segments: texts.map((text) => ({ text, ref: null })) };
  }

  static joined(paragraph: { segments: { text: string }[] }): string {
    return paragraph.segments.map(({ text }) => text).join('');
  }
}
