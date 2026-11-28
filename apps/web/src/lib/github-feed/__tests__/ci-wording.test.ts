import { describe, expect, it } from 'vitest';
import { CiWording } from '#lib/github-feed/ci-wording.ts';
import { now } from './support/ci-samples.ts';

describe('CiWording', () => {
  it('says a check that began failing hours ago has failed for under a day', () => {
    const since = new Date(now.getTime() - 3 * 60 * 60 * 1000);

    expect(CiWording.failingFor({ since, now })).toBe(
      'failing for under a day',
    );
  });

  it('says a check that began failing 25 hours ago has failed for 1 day', () => {
    const since = new Date(now.getTime() - 25 * 60 * 60 * 1000);

    expect(CiWording.failingFor({ since, now })).toBe('failing for 1 day');
  });
});
