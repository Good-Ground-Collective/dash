import { describe, expect, it } from 'vitest';

import { LastUsedWording } from '#lib/wording/last-used-wording.ts';

const wording = new LastUsedWording();
const now = new Date('2026-11-26T18:00:00Z');

class Samples {
  static secondsFromNow(seconds: number): Date {
    return new Date(now.getTime() + seconds * 1000);
  }
}

describe('LastUsedWording.used', () => {
  it('says never used when there is no last use', () => {
    expect(wording.used(null, now)).toBe('Never used');
  });

  it('says just now within a minute of now', () => {
    expect(wording.used(Samples.secondsFromNow(-30), now)).toBe(
      'Used just now',
    );
  });

  it('says just now for a time ahead of now', () => {
    expect(wording.used(Samples.secondsFromNow(5 * 60), now)).toBe(
      'Used just now',
    );
  });

  it('switches to minutes at exactly one minute', () => {
    expect(wording.used(Samples.secondsFromNow(-60), now)).toBe(
      'Used 1 minute ago',
    );
  });

  it('says hours for a use a couple of hours ago', () => {
    expect(wording.used(Samples.secondsFromNow(-2 * 3600), now)).toBe(
      'Used 2 hours ago',
    );
  });

  it('says the UTC date once the use is 30 days old', () => {
    expect(wording.used(Samples.secondsFromNow(-30 * 86_400), now)).toBe(
      'Last used Oct 27, 2026',
    );
  });

  it('still says days just under 30 days old', () => {
    expect(wording.used(Samples.secondsFromNow(-29 * 86_400), now)).toBe(
      'Used 29 days ago',
    );
  });
});

describe('LastUsedWording.date', () => {
  it('formats a late-evening UTC instant as that UTC day', () => {
    expect(wording.date(new Date('2026-11-01T23:30:00Z'))).toBe('Nov 1, 2026');
  });
});
