import { describe, expect, it } from 'vitest';
import { ContextLinks } from '#lib/questions/context-links.ts';

describe('ContextLinks', () => {
  it.each(['https://example.com/a?b=1', 'http://localhost:5173/x'])(
    'opens %s',
    (url) => {
      expect(ContextLinks.opens(url)).toBe(true);
    },
  );

  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,hi',
    '/settings',
    '//example.com',
    'not a url',
  ])('leaves %s as text', (url) => {
    expect(ContextLinks.opens(url)).toBe(false);
  });
});
