import type { BriefingWritten } from '#src/briefing/contracts/briefing-written.ts';

export const worstCaseMicroUsd = 400_000;
export const prices = {
  inputUsdPerMTok: 0.1,
  cachedInputUsdPerMTok: 0.01,
  outputUsdPerMTok: 0.5,
};

export const written: BriefingWritten = {
  opening: {
    segments: [{ text: 'Work continues on the card. It is close.', url: null }],
  },
  actions: [
    {
      segments: [
        { text: 'Review ', url: null },
        { text: 'the pull request', url: 'https://github.com/acme/web/pull/7' },
        { text: '.', url: null },
      ],
    },
  ],
  closing: {
    segments: [
      {
        text: 'At this rate the card should reach verification by the next update.',
        url: null,
      },
    ],
  },
  unknownRefs: 0,
  model: 'gpt-test',
  tokens: { input: 1000, cachedInput: 0, output: 200, reasoning: 0 },
  costMicroUsd: 250,
  prices,
};
