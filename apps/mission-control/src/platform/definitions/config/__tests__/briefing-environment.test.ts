import { describe, expect, it } from 'vitest';

import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { ConfigError } from '#src/platform/errors.ts';

const environment = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:5432/mission_control',
  BETTER_AUTH_SECRET: 'a-secret-that-is-long-enough-for-tests',
  BETTER_AUTH_URL: 'http://localhost:3000',
  BRIEFING_MODEL: 'gpt-default',
  BRIEFING_INPUT_USD_PER_MTOK: '1',
  BRIEFING_CACHED_INPUT_USD_PER_MTOK: '0.1',
  BRIEFING_OUTPUT_USD_PER_MTOK: '5',
};

const standard = {
  model: 'gpt-default',
  prices: {
    inputUsdPerMTok: 1,
    cachedInputUsdPerMTok: 0.1,
    outputUsdPerMTok: 5,
  },
};

const extra = {
  model: 'gpt-big',
  inputUsdPerMTok: 2,
  cachedInputUsdPerMTok: 0.2,
  outputUsdPerMTok: 10,
};

const bigPriced = {
  model: 'gpt-big',
  prices: {
    inputUsdPerMTok: 2,
    cachedInputUsdPerMTok: 0.2,
    outputUsdPerMTok: 10,
  },
};

describe('the briefing models a workspace may pick', () => {
  it.each([
    ['unset', {}],
    ['empty', { BRIEFING_EXTRA_MODELS: '' }],
    ['an empty list', { BRIEFING_EXTRA_MODELS: '[]' }],
  ])('are BRIEFING_MODEL alone when BRIEFING_EXTRA_MODELS is %s', (_, set) => {
    const config = new AppConfig({ ...environment, ...set });

    expect(config.briefingModels).toEqual([standard]);
  });

  it('are BRIEFING_MODEL and then each extra one with its own prices', () => {
    const config = new AppConfig({
      ...environment,
      BRIEFING_EXTRA_MODELS: JSON.stringify([extra]),
      OPENAI_API_KEY: 'sk-test',
    });

    expect(config.briefingModels).toEqual([standard, bigPriced]);
    expect(config.briefing).toMatchObject({
      ...standard,
      models: [standard, bigPriced],
    });
  });

  it.each([
    ['text that isn’t JSON', 'gpt-big', 'Expected a JSON array'],
    ['an object', JSON.stringify(extra), 'expected array'],
    [
      'a missing price',
      JSON.stringify([{ ...extra, outputUsdPerMTok: undefined }]),
      'outputUsdPerMTok',
    ],
    [
      'a negative price',
      JSON.stringify([{ ...extra, inputUsdPerMTok: -1 }]),
      'inputUsdPerMTok',
    ],
    [
      'a price as text',
      JSON.stringify([{ ...extra, inputUsdPerMTok: '2' }]),
      'inputUsdPerMTok',
    ],
    ['an unknown field', JSON.stringify([{ ...extra, price: 1 }]), 'price'],
    ['a nameless model', JSON.stringify([{ ...extra, model: '' }]), 'model'],
    [
      'the default model again',
      JSON.stringify([{ ...extra, model: 'gpt-default' }]),
      'got gpt-default again',
    ],
    ['one model twice', JSON.stringify([extra, extra]), 'got gpt-big again'],
  ])('fail boot on %s, naming the variable', (_, value, problem) => {
    const build = (): AppConfig =>
      new AppConfig({ ...environment, BRIEFING_EXTRA_MODELS: value });

    expect(build).toThrow(ConfigError);
    expect(build).toThrow(/BRIEFING_EXTRA_MODELS/u);
    expect(build).toThrow(problem);
  });
});
