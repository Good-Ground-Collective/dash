import { describe, expect, it } from 'vitest';
import { sidebarChoiceCookie } from '#lib/shell/sidebar/sidebar-choice-cookie.ts';

describe('SidebarChoiceCookie', () => {
  it.each([
    [undefined, 'collapsed'],
    ['expanded', 'expanded'],
    ['collapsed', 'collapsed'],
    ['', 'collapsed'],
    ['wide', 'collapsed'],
  ])('reads %j as %s', (raw, choice) => {
    expect(sidebarChoiceCookie.parse(raw)).toBe(choice);
  });
});
