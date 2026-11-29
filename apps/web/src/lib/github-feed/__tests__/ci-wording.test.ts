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

describe('CiWording commit messages', () => {
  it('keeps only the first line of a multi-paragraph message', () => {
    expect(
      CiWording.firstLine(
        'Deploy the site\r\n\nMoves staging to the new image.',
      ),
    ).toBe('Deploy the site');
  });

  it('is empty for a blank message', () => {
    expect(CiWording.firstLine('')).toBe('');
  });
});

describe('CiWording jobs without a failing step', () => {
  it.each([
    ['cancelled', 'This job was cancelled before a step failed.'],
    ['timed_out', 'This job timed out before a step failed.'],
    ['skipped', 'This job was skipped.'],
    ['failure', 'This job failed before any step reported a failure.'],
    [null, 'GitHub marked no step of this job as failed.'],
  ])('explains a job that ended %s', (conclusion, reason) => {
    expect(CiWording.withoutFailingStep(conclusion)).toBe(reason);
  });
});
