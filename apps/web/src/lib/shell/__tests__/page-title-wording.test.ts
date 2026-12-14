import { describe, expect, it } from 'vitest';
import { PageTitleWording } from '#lib/shell/page-title-wording.ts';

describe('PageTitleWording', () => {
  it.each([
    ['Home', 0, 'Home · Dash'],
    ['Home', 1, '(1) Home · Dash'],
    [
      'Service accounts · Settings',
      12,
      '(12) Service accounts · Settings · Dash',
    ],
  ])('titles %j with %i waiting as %j', (title, count, expected) => {
    expect(PageTitleWording.of({ title, count })).toBe(expected);
  });
});
